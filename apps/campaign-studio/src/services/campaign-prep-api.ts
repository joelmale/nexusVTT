import {
  campaignObjectRefKey,
  type MapSettings,
  type CampaignEntry,
  type CampaignObjectRef,
  type SceneTemplate,
  type SessionPlan,
  type SessionPlanStep,
} from '@nexus/game-contracts';

import type {
  EncounterMonsterStats,
  SessionStepViewModel,
} from '@/features/session-plan/sessionPlanModels';
import { toCommandSelectValue } from '@/features/session-plan/stepCommand';
import { mentionsToPlainText } from '@/lib/mentions';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class PublishValidationError extends Error {
  readonly stepId?: string;

  constructor(message: string, stepId?: string) {
    super(message);
    this.name = 'PublishValidationError';
    this.stepId = stepId;
  }
}

interface UserProfile {
  id: string;
}

interface PrepObjectRecord {
  currentRevision: number;
  id: string;
  kind: string;
  status: string;
  title: string;
}

export interface UserAsset {
  id: string;
  name: string;
  /** Path under the asset root, for example users/<id>/<file>. */
  fullImage?: string;
  category?: string;
  tags?: string[];
  thumbnail?: string;
  size?: number;
  source?: string;
  /** ISO timestamp; absent on assets uploaded before it was recorded. */
  createdAt?: string;
}

interface AuthoredObjectResponse {
  object: PrepObjectRecord;
}

export interface PublishResponse {
  plan: SessionPlan;
  published: true;
}

export interface PublishSessionPlanInput {
  planId?: string;
  sessionId?: string;
  authoring?: import('@/demo/ashes-of-veyra/types').SessionPlan;
  activationRequestId?: string;
  campaignId: string;
  campaignDescription?: string;
  campaignTitle: string;
  planTitle: string;
  revision: number;
  sceneMapPath?: string;
  mapAssetId?: string;
  steps: SessionStepViewModel[];
}

const DEFAULT_MAP_ASSET_NAME = 'Session Scene Map';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getRequestErrorMessage(body: unknown, status: number): string {
  if (!isRecord(body)) return `Request failed with status ${status}`;
  if (typeof body.error === 'string') return body.error;

  if (isRecord(body.validation) && Array.isArray(body.validation.issues)) {
    const issue = body.validation.issues.find(isRecord);
    if (issue && typeof issue.message === 'string') {
      return typeof issue.path === 'string'
        ? `${issue.message} (${issue.path})`
        : issue.message;
    }
  }

  return `Request failed with status ${status}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body instanceof FormData
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...init?.headers,
    },
  });
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(getRequestErrorMessage(body, response.status));
  }
  return body as T;
}

export class AuthenticationRequiredError extends Error {
  readonly code = 'authentication-required';

  constructor(
    message = 'Authentication required. Please sign in to Nexus VTT.',
  ) {
    super(message);
    this.name = 'AuthenticationRequiredError';
  }
}

export async function ensureSession(): Promise<UserProfile> {
  const profileResponse = await fetch('/api/users/profile', {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
  });

  if (profileResponse.ok) {
    return (await profileResponse.json()) as UserProfile;
  }

  // Development-only bootstrapping: explicitly opt-in and dead-code-eliminated in production
  if (
    import.meta.env.DEV &&
    import.meta.env.VITE_DEV_AUTH_BOOTSTRAP === 'true'
  ) {
    const devEmail = import.meta.env.VITE_DEV_AUTH_EMAIL || 'dm@nexusvtt.local';
    const devPassword =
      import.meta.env.VITE_DEV_AUTH_PASSWORD || 'nexus-dev-password-123';

    try {
      await request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: devEmail, password: devPassword }),
      });
    } catch {
      await request('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: devEmail,
          password: devPassword,
          displayName: 'Dungeon Master',
        }),
      });
    }
    return request<UserProfile>('/api/users/profile');
  }

  const body = (await profileResponse.json().catch(() => null)) as unknown;
  const message = getRequestErrorMessage(body, profileResponse.status);
  if (profileResponse.status === 401 || profileResponse.status === 403) {
    throw new AuthenticationRequiredError(
      message.includes('status')
        ? 'Authentication required. Please sign in to Nexus VTT.'
        : message,
    );
  }
  throw new Error(message);
}

export async function uploadAsset(
  userId: string,
  name: string,
  content: Blob,
  fileName: string,
  category: string,
): Promise<UserAsset> {
  const form = new FormData();
  form.append('file', new File([content], fileName, { type: content.type }));
  form.append('name', name);
  form.append('category', category);
  const uploaded = await request<{ asset: UserAsset }>(
    `/api/user/${encodeURIComponent(userId)}/upload`,
    { method: 'POST', body: form },
  );
  return uploaded.asset;
}

/** What the asset service accepts for a map image (see its upload route). */
export const MAP_IMAGE_TYPES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
];
export const MAP_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** Why a file cannot be uploaded as a map image, or undefined when it can. */
export function mapImageProblem(file: {
  type: string;
  size: number;
}): string | undefined {
  if (!MAP_IMAGE_TYPES.includes(file.type)) {
    return 'Use a PNG, JPEG or WebP image.';
  }
  if (file.size > MAP_IMAGE_MAX_BYTES) {
    return 'That image is over 5 MB. Choose a smaller image or export it as WebP.';
  }
  return undefined;
}

export interface UploadedMapImage {
  assetId: string;
  /** Path the image is served from. */
  url: string;
}

/**
 * Uploads a map image to the signed-in user's assets (category maps) and
 * returns the real asset id and the path it is served from.
 */
export async function uploadMapImage(
  file: File,
  name: string,
): Promise<UploadedMapImage> {
  const problem = mapImageProblem(file);
  if (problem) throw new Error(problem);
  const profile = await ensureSession();
  const asset = await uploadAsset(profile.id, name, file, file.name, 'maps');
  if (!asset.fullImage) {
    throw new Error('The server did not return where the image was saved.');
  }
  return { assetId: asset.id, url: `/${asset.fullImage.replace(/^\/+/, '')}` };
}

async function ensureTextAsset(
  userId: string,
  assets: UserAsset[],
  name: string,
  text: string,
  identity = name,
): Promise<UserAsset> {
  const assetName = `${name} [${await sourceDigest(`${identity}:${text}`)}]`;
  const existing = assets.find((asset) => asset.name === assetName);
  if (existing) return existing;
  const cleanText = mentionsToPlainText(text);
  const asset = await uploadAsset(
    userId,
    assetName,
    new Blob([cleanText || name], { type: 'text/plain' }),
    `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`,
    'documents',
  );
  assets.push(asset);
  return asset;
}

async function ensureMapAsset(
  userId: string,
  assets: UserAsset[],
  sceneMapPath: string,
): Promise<UserAsset> {
  const response = await fetch(sceneMapPath);
  if (!response.ok) throw new Error('The session scene map is unavailable.');
  const content = await response.blob();
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    await content.arrayBuffer(),
  );
  const contentKey = Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const assetName = `${DEFAULT_MAP_ASSET_NAME} [${await sourceDigest(`${sceneMapPath}:${contentKey}`)}]`;
  const existing = assets.find((asset) => asset.name === assetName);
  if (existing) return existing;
  const asset = await uploadAsset(
    userId,
    assetName,
    content,
    'session-scene-map.png',
    'maps',
  );
  assets.push(asset);
  return asset;
}

async function sourceDigest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

async function sourceUuid(value: string): Promise<string> {
  const hex = await sourceDigest(value);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function lexicalContent(text: string): CampaignEntry['content'] {
  return {
    format: 'lexical',
    schemaVersion: 1,
    value: {
      root: {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [{ type: 'text', text }],
          },
        ],
      },
    },
  };
}

async function createPrepObject(
  campaignId: string,
  kind: string,
  data: CampaignEntry | SceneTemplate | SessionPlan,
): Promise<PrepObjectRecord> {
  const result = await request<AuthoredObjectResponse>(
    `/api/campaigns/${campaignId}/prep/objects`,
    {
      method: 'POST',
      body: JSON.stringify({
        kind,
        data,
        requestId: crypto.randomUUID(),
      }),
    },
  );
  return result.object;
}

async function revisePrepObject(
  campaignId: string,
  object: PrepObjectRecord,
  data: CampaignEntry | SceneTemplate | SessionPlan,
): Promise<PrepObjectRecord> {
  const result = await request<AuthoredObjectResponse>(
    `/api/campaigns/${campaignId}/prep/objects/${object.id}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        data,
        expectedRevision: object.currentRevision,
        requestId: crypto.randomUUID(),
      }),
    },
  );
  return result.object;
}

function campaignObjectRef(
  campaignId: string,
  object: PrepObjectRecord,
): Extract<CampaignObjectRef, { target: 'campaign-object' }> {
  return {
    target: 'campaign-object',
    campaignId,
    id: object.id,
    revision: object.currentRevision,
  };
}

async function ensureEntry(
  campaignId: string,
  existingObjects: PrepObjectRecord[],
  step: SessionStepViewModel,
  now: string,
): Promise<PrepObjectRecord> {
  if (step.objectId) {
    const linked = existingObjects.find(
      (object) => object.id === step.objectId,
    );
    if (!linked)
      throw new PublishValidationError(
        `Link the missing campaign object for "${step.title}" before publishing.`,
        step.id,
      );
    return linked;
  }
  if (step.command === 'reveal-entry') {
    throw new PublishValidationError(
      `Select a target entry for "${step.title}" before publishing.`,
      step.id,
    );
  }
  const objectId = await sourceUuid(`entry:${campaignId}:${step.id}`);
  const existing = existingObjects.find(
    (object) => object.kind === 'note' && object.id === objectId,
  );
  const data: CampaignEntry = {
    id: existing?.id ?? objectId,
    campaignId,
    schemaVersion: 1,
    revision: existing ? existing.currentRevision + 1 : 1,
    kind: 'note',
    title: step.title,
    visibility: step.visibility === 'shared' ? 'players' : 'dm-only',
    content: lexicalContent(mentionsToPlainText(step.body || step.title)),
    links: [],
    tags: step.track === 'parallel' ? ['parallel-thread'] : [],
    createdAt: now,
    updatedAt: now,
  };
  const saved = existing
    ? await revisePrepObject(campaignId, existing, data)
    : await createPrepObject(campaignId, 'note', data);
  if (!existing) existingObjects.push(saved);
  return saved;
}

async function ensureScene(
  campaignId: string,
  existingObjects: PrepObjectRecord[],
  mapAsset: UserAsset,
  title: string,
  now: string,
  sourceKey = title,
  sceneIdOverride?: string,
  settings: MapSettings = {},
): Promise<PrepObjectRecord> {
  const collidesWithNonSceneObject = Boolean(
    sceneIdOverride &&
      existingObjects.some(
        (object) =>
          object.id === sceneIdOverride && object.kind !== 'scene-template',
      ),
  );
  const sceneId =
    sceneIdOverride && !collidesWithNonSceneObject
      ? sceneIdOverride
      : await sourceUuid(`scene:${campaignId}:${sourceKey}`);
  const existing = existingObjects.find(
    (object) => object.kind === 'scene-template' && object.id === sceneId,
  );
  if (existing) {
    const detail = await request<{ revision: { data: SceneTemplate } }>(
      `/api/campaigns/${campaignId}/prep/objects/${existing.id}`,
    );
    const previous = detail.revision.data;
    const grid = { ...previous.grid, ...settings.grid };
    const lighting = { ...previous.lighting, ...settings.lighting };
    const fogPreset = settings.fogPreset
      ? {
          mode:
            settings.fogPreset === 'clear'
              ? ('off' as const)
              : ('concealed' as const),
          revealedShapes: [] as unknown[],
        }
      : previous.fogPreset;
    if (previous.backgroundAssetRef.assetId === mapAsset.id &&
        JSON.stringify(previous.grid ?? {}) === JSON.stringify(grid) &&
        JSON.stringify(previous.lighting ?? {}) === JSON.stringify(lighting) &&
        JSON.stringify(previous.fogPreset) === JSON.stringify(fogPreset))
      return existing;
    return revisePrepObject(campaignId, existing, {
      ...previous,
      grid,
      lighting,
      fogPreset,
      revision: existing.currentRevision + 1,
      backgroundAssetRef: { target: 'asset', assetId: mapAsset.id },
      updatedAt: now,
    });
  }
  const data: SceneTemplate = {
    id: sceneId,
    campaignId,
    schemaVersion: 1,
    revision: 1,
    name: title,
    backgroundAssetRef: { target: 'asset', assetId: mapAsset.id },
    grid: {
      enabled: true,
      type: 'square',
      size: 100,
      offsetX: 0,
      offsetY: 0,
      snapToGrid: true,
      ...settings.grid,
    },
    lighting: {
      enabled: true,
      globalIllumination: false,
      ambientLight: 0.35,
      darkness: 0.65,
      ...settings.lighting,
    },
    fogPreset: { mode: settings.fogPreset === 'clear' ? 'off' : 'concealed', revealedShapes: [] },
    createdAt: now,
    updatedAt: now,
  };
  const saved = await createPrepObject(campaignId, 'scene-template', data);
  existingObjects.push(saved);
  return saved;
}

export interface CreateSceneTemplateInput {
  campaignId: string;
  mapTitle: string;
  assetId?: string;
  mapImagePath?: string;
  pinLabel?: string;
  grid?: {
    enabled?: boolean;
    type?: 'square' | 'hex';
    size?: number;
    offsetX?: number;
    offsetY?: number;
    snapToGrid?: boolean;
  };
  lighting?: {
    enabled?: boolean;
    globalIllumination?: boolean;
    ambientLight?: number;
    darkness?: number;
  };
  fogPreset?: {
    mode?: 'off' | 'concealed';
    preset?: 'clear' | 'unexplored' | 'full' | 'custom';
    revealedShapes?: unknown[];
  };
}

function isBundledOrPathAssetId(assetId: string): boolean {
  return (
    assetId.startsWith('default-map-') ||
    assetId.startsWith('library:') ||
    assetId.startsWith('demo-') ||
    assetId.startsWith('/') ||
    assetId.startsWith('http://') ||
    assetId.startsWith('https://')
  );
}

/**
 * Creates a new scene template from an authored campaign map.
 */
export async function createSceneTemplateFromMap(
  input: CreateSceneTemplateInput,
): Promise<PrepObjectRecord> {
  const profile = await ensureSession();
  const now = new Date().toISOString();
  const sceneTitle = input.pinLabel
    ? `${input.mapTitle} - ${input.pinLabel}`
    : input.mapTitle;
  let assetId = input.assetId ?? 'demo-map-scene';
  if (input.mapImagePath && (!input.assetId || isBundledOrPathAssetId(assetId))) {
    const assetResponse = await request<{ assets: UserAsset[] }>(
      `/api/user/${encodeURIComponent(profile.id)}/assets`,
      { cache: 'no-store' },
    );
    const uploaded = await ensureMapAsset(
      profile.id,
      [...assetResponse.assets],
      input.mapImagePath,
    );
    assetId = uploaded.id;
  }
  const fogMode =
    input.fogPreset?.mode ??
    (input.fogPreset?.preset === 'clear' ? 'off' : 'concealed');
  const data: SceneTemplate = {
    id: crypto.randomUUID(),
    campaignId: input.campaignId,
    schemaVersion: 1,
    revision: 1,
    name: sceneTitle,
    backgroundAssetRef: { target: 'asset', assetId },
    grid: {
      enabled: input.grid?.enabled ?? true,
      type: input.grid?.type ?? 'square',
      size: input.grid?.size ?? 100,
      offsetX: input.grid?.offsetX ?? 0,
      offsetY: input.grid?.offsetY ?? 0,
      snapToGrid: input.grid?.snapToGrid ?? true,
    },
    lighting: {
      enabled: input.lighting?.enabled ?? true,
      globalIllumination: input.lighting?.globalIllumination ?? false,
      ambientLight: input.lighting?.ambientLight ?? 0.35,
      darkness: input.lighting?.darkness ?? 0.65,
    },
    fogPreset: {
      mode: fogMode,
      revealedShapes: (input.fogPreset?.revealedShapes as unknown[]) ?? [],
    },
    createdAt: now,
    updatedAt: now,
  };
  return createPrepObject(input.campaignId, 'scene-template', data);
}

export interface MaterializedEncounterRef {
  encounterRef: { kind: 'encounter'; id: string; revision: number };
  monsterCount: number;
  created: boolean;
}

/**
 * Publishes an authored encounter as the library definitions the VTT deploys
 * from, and returns the pinned ref for a deploy-encounter step. Idempotent.
 */
export async function materializeEncounter(
  campaignId: string,
  encounterId: string,
  monsters: EncounterMonsterStats[],
): Promise<MaterializedEncounterRef> {
  return request<MaterializedEncounterRef>(
    `/api/campaigns/${encodeURIComponent(campaignId)}/prep/encounters/${encodeURIComponent(encounterId)}/materialize`,
    { method: 'POST', body: JSON.stringify({ monsters }) },
  );
}

async function buildContractSteps(
  input: PublishSessionPlanInput,
  campaignId: string,
  userId: string,
  assets: UserAsset[],
  existingObjects: PrepObjectRecord[],
  now: string,
): Promise<SessionPlanStep[]> {
  const orderedSteps = [
    ...input.steps.filter((step) => step.track === 'main'),
    ...input.steps.filter((step) => step.track === 'parallel'),
  ];
  const result: SessionPlanStep[] = [];

  for (const step of orderedSteps) {
    const command = toCommandSelectValue(step.command);
    const base = {
      id: crypto.randomUUID(),
      title: step.title,
      estimatedMinutes: step.durationMinutes,
      visibility:
        step.visibility === 'shared'
          ? ('players' as const)
          : ('dm-only' as const),
      track: step.track,
    };

    if (command === 'reveal-entry') {
      const entry = await ensureEntry(campaignId, existingObjects, step, now);
      result.push({
        ...base,
        type: 'open-entry',
        entryRef: campaignObjectRef(campaignId, entry),
      });
      continue;
    }

    if (command === 'open-scene') {
      const sceneTargetId = step.sceneTemplateId || step.objectId;
      const existingScene = sceneTargetId
        ? existingObjects.find(
            (object) =>
              object.kind === 'scene-template' && object.id === sceneTargetId,
          )
        : undefined;
      if (
        existingScene &&
        !step.mapAssetId &&
        !step.mapImagePath &&
        !input.mapAssetId &&
        !input.sceneMapPath
      ) {
        result.push({
          ...base,
          type: 'activate-scene',
          sceneTemplateRef: campaignObjectRef(campaignId, existingScene),
        });
        continue;
      }

      const assetId = step.mapAssetId || input.mapAssetId;
      const mapPath = step.mapImagePath || input.sceneMapPath;
      const mapAsset =
        assetId &&
        !assetId.startsWith('default-map-') &&
        !assetId.startsWith('demo-')
          ? { id: assetId, name: step.title }
          : mapPath
            ? await ensureMapAsset(userId, assets, mapPath)
            : undefined;

      if (mapAsset) {
        const scene = await ensureScene(
          campaignId,
          existingObjects,
          mapAsset,
          step.title,
          now,
          step.objectId || step.id,
          step.sceneTemplateId,
          step.mapSettings,
        );
        if (
          !isBundledOrPathAssetId(mapAsset.id) &&
          !assets.some((item) => item.id === mapAsset.id)
        ) {
          const check = await fetch(
            `/api/campaigns/${encodeURIComponent(campaignId)}/prep/assets/${encodeURIComponent(mapAsset.id)}`,
            { credentials: 'include' },
          );
          if (check.status === 404) {
            throw new PublishValidationError(
              `The map asset for "${step.title}" is missing. Restore or re-upload the map before publishing.`,
              step.id,
            );
          }
          if (!check.ok) {
            throw new Error(
              `Could not verify the map asset for "${step.title}". Please try again.`,
            );
          }
        }
        result.push({
          ...base,
          type: 'activate-scene',
          sceneTemplateRef: campaignObjectRef(campaignId, scene),
        });
        continue;
      }
      throw new PublishValidationError(
        `Select a map or linked scene for "${step.title}" before publishing.`,
        step.id,
      );
    }

    if (command === 'deploy-encounter') {
      const encounterId = step.encounterId || step.objectId;
      if (!encounterId || !UUID_PATTERN.test(encounterId))
        throw new PublishValidationError(
          `Select a valid campaign encounter for "${step.title}" before publishing.`,
          step.id,
        );
      const { encounterRef } = await materializeEncounter(
        campaignId,
        encounterId,
        step.encounterMonsters ?? [],
      );
      result.push({ ...base, type: 'deploy-encounter', encounterRef });
      continue;
    }

    if (command === 'share-handout') {
      const publicText = mentionsToPlainText(step.handoutBody ?? '').trim();
      if (step.visibility !== 'shared' || !step.title.trim() || !publicText) {
        throw new PublishValidationError(
          'Choose a shared handout with a player title and text before publishing.',
          step.id,
        );
      }
      const asset = await ensureTextAsset(
        userId,
        assets,
        step.title,
        publicText,
        `${campaignId}:${step.objectId || step.id}`,
      );
      result.push({
        ...base,
        type: 'share-handout',
        publicText,
        assetRef: { target: 'asset', assetId: asset.id },
      });
      continue;
    }

    result.push({
      ...base,
      type: 'reminder',
      text: mentionsToPlainText(step.body || step.title),
    });
  }

  return result;
}

function getSessionPlanDependencies(
  steps: SessionPlanStep[],
): CampaignObjectRef[] {
  const dependencies: CampaignObjectRef[] = [];
  const dependencyKeys = new Set<string>();

  for (const step of steps) {
    let reference: CampaignObjectRef | undefined;

    switch (step.type) {
      case 'open-entry':
        reference = step.entryRef;
        break;
      case 'activate-scene':
        reference = step.sceneTemplateRef;
        break;
      case 'deploy-encounter':
        reference = { target: 'definition', ref: step.encounterRef };
        break;
      case 'share-handout':
        reference = step.assetRef;
        break;
      case 'reminder':
        break;
    }

    if (!reference) continue;
    const key = campaignObjectRefKey(reference);
    if (dependencyKeys.has(key)) continue;
    dependencyKeys.add(key);
    dependencies.push(reference);
  }

  return dependencies;
}

export async function publishSessionPlan(
  input: PublishSessionPlanInput,
): Promise<PublishResponse> {
  const profile = await ensureSession();
  const campaignId = input.campaignId;
  const [assetResponse, objectResponse] = await Promise.all([
    request<{ assets: UserAsset[] }>(
      `/api/user/${encodeURIComponent(profile.id)}/assets`,
      { cache: 'no-store' },
    ),
    request<{ objects: PrepObjectRecord[] }>(
      `/api/campaigns/${campaignId}/prep/objects`,
    ),
  ]);
  const now = new Date().toISOString();
  const steps = await buildContractSteps(
    input,
    campaignId,
    profile.id,
    assetResponse.assets,
    objectResponse.objects,
    now,
  );
  let plan = await resolvePlanObject(input, objectResponse.objects);
  if (plan && input.planId && plan.currentRevision !== input.revision) {
    throw new Error(
      'This plan changed elsewhere. Reload the current revision before publishing.',
    );
  }

  const planId = plan?.id ?? crypto.randomUUID();
  const revision = plan ? plan.currentRevision + 1 : 1;
  const data: SessionPlan = {
    id: planId,
    campaignId,
    schemaVersion: 1,
    revision,
    title: input.planTitle,
    status: 'draft',
    steps,
    dependencies: getSessionPlanDependencies(steps),
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    ...(input.authoring
      ? {
          authoring: {
            ...input.authoring,
            version: 1,
            defaultVisibility: input.authoring.defaultVisibility ?? 'dm-only',
          },
        }
      : {}),
    createdAt: now,
    updatedAt: now,
  };

  if (!plan) {
    plan = await createPrepObject(campaignId, 'session-plan', data);
  }

  return request<PublishResponse>(
    `/api/campaigns/${campaignId}/prep/objects/${plan.id}/publish`,
    {
      method: 'POST',
      body: JSON.stringify({
        expectedRevision: plan.currentRevision,
        requestId: crypto.randomUUID(),
        ...(plan.currentRevision < revision ? { data } : {}),
      }),
    },
  );
}

export interface ActiveRunSummaryInfo {
  activationId: string;
  sessionPlanId: string;
  planTitle?: string | null;
  pinnedRevision: number;
  sessionId: string;
  currentStepIndex: number;
  latestPublishedRevision?: number | null;
}

export interface SessionPlanStatus {
  planId?: string;
  campaignId?: string;
  status: 'draft' | 'ready' | 'none';
  revision?: number;
  published: boolean;
  activeSessionId?: string;
  activeActivationId?: string;
  pinnedRevision?: number;
  activeCurrentStepIndex?: number;
  latestPublishedRevision?: number;
  isActivated?: boolean;
  activeRuns?: ActiveRunSummaryInfo[];
}

export async function fetchSessionPlanStatus(input: {
  campaignId: string;
  planTitle?: string;
  sessionId?: string;
  planId?: string;
}): Promise<SessionPlanStatus> {
  await ensureSession();
  const objectResponse = await request<{ objects: PrepObjectRecord[] }>(
    `/api/campaigns/${input.campaignId}/prep/objects?kind=session-plan`,
  );
  const plan = await resolvePlanObject(input, objectResponse.objects);
  if (!plan) {
    return {
      campaignId: input.campaignId,
      status: 'draft',
      published: false,
    };
  }

  let activeRes: {
    activation?: {
      id: string;
      sessionId: string;
      sessionPlanId: string;
      planRevision?: number;
      currentStepIndex?: number;
      status: string;
    };
    latestPublishedRevision?: number;
  } | null = null;
  let activeRuns: ActiveRunSummaryInfo[] | undefined;

  const activeResponse = await fetch(
    `/api/campaigns/${input.campaignId}/session-plans/active`,
    {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    },
  ).catch(() => null);

  if (activeResponse?.ok) {
    activeRes = (await activeResponse.json().catch(() => null)) as typeof activeRes;
  } else if (activeResponse?.status === 409) {
    const listRes = await request<{
      activations?: Array<{
        activation: {
          id: string;
          sessionPlanId: string;
          planRevision: number;
          sessionId: string;
          currentStepIndex: number;
          status: string;
        };
        planTitle?: string | null;
        latestPublishedRevision?: number | null;
      }>;
    }>(`/api/campaigns/${input.campaignId}/session-plans/activations`).catch(
      () => null,
    );
    if (listRes?.activations) {
      activeRuns = listRes.activations.map((item) => ({
        activationId: item.activation.id,
        sessionPlanId: item.activation.sessionPlanId,
        planTitle: item.planTitle,
        pinnedRevision: item.activation.planRevision,
        sessionId: item.activation.sessionId,
        currentStepIndex: item.activation.currentStepIndex,
        latestPublishedRevision: item.latestPublishedRevision,
      }));
      const matching = activeRuns.find((run) => run.sessionPlanId === plan.id);
      if (matching) {
        activeRes = {
          activation: {
            id: matching.activationId,
            sessionId: matching.sessionId,
            sessionPlanId: matching.sessionPlanId,
            planRevision: matching.pinnedRevision,
            currentStepIndex: matching.currentStepIndex,
            status: 'active',
          },
          ...(typeof matching.latestPublishedRevision === 'number'
            ? { latestPublishedRevision: matching.latestPublishedRevision }
            : {}),
        };
      }
    }
  }

  const isActivated =
    activeRes?.activation?.sessionPlanId === plan.id &&
    activeRes.activation.status === 'active';
  const latestPublishedRevision =
    typeof activeRes?.latestPublishedRevision === 'number'
      ? activeRes.latestPublishedRevision
      : plan.status === 'ready'
        ? plan.currentRevision
        : undefined;

  return {
    planId: plan.id,
    campaignId: input.campaignId,
    status: plan.status === 'ready' ? 'ready' : 'draft',
    revision: plan.currentRevision,
    published: plan.status === 'ready',
    activeSessionId: activeRes?.activation?.sessionId,
    isActivated,
    ...(isActivated && activeRes?.activation?.id
      ? { activeActivationId: activeRes.activation.id }
      : {}),
    ...(isActivated && typeof activeRes?.activation?.planRevision === 'number'
      ? { pinnedRevision: activeRes.activation.planRevision }
      : {}),
    ...(isActivated &&
    typeof activeRes?.activation?.currentStepIndex === 'number'
      ? { activeCurrentStepIndex: activeRes.activation.currentStepIndex }
      : {}),
    ...(latestPublishedRevision !== undefined
      ? { latestPublishedRevision }
      : {}),
    ...(activeRuns ? { activeRuns } : {}),
  };
}

export interface ActivatePlanResponse {
  activation: {
    id: string;
    campaignId: string;
    sessionPlanId: string;
    planRevision: number;
    sessionId: string;
    currentStepIndex: number;
    status: string;
  };
  plan: SessionPlan;
}

export async function activateSessionPlan(
  input: PublishSessionPlanInput,
): Promise<ActivatePlanResponse> {
  await ensureSession();
  const objectResponse = await request<{ objects: PrepObjectRecord[] }>(
    `/api/campaigns/${input.campaignId}/prep/objects?kind=session-plan`,
  );
  const existingPlan = await resolvePlanObject(input, objectResponse.objects);
  if (
    (input.planId || input.sessionId) &&
    (!existingPlan ||
      existingPlan.status !== 'ready' ||
      existingPlan.currentRevision !== input.revision)
  ) {
    throw new Error('Publish the current draft before playing it in VTT.');
  }

  // If the plan is already published (ready), activate without creating a new revision
  if (existingPlan && existingPlan.status === 'ready') {
    return request<ActivatePlanResponse>(
      `/api/campaigns/${input.campaignId}/session-plans/${existingPlan.id}/activate`,
      {
        method: 'POST',
        body: JSON.stringify({
          planRevision: existingPlan.currentRevision,
          requestId: input.activationRequestId ?? crypto.randomUUID(),
        }),
      },
    );
  }

  // Not yet published: publish first, then activate
  const published = await publishSessionPlan(input);
  return request<ActivatePlanResponse>(
    `/api/campaigns/${published.plan.campaignId}/session-plans/${published.plan.id}/activate`,
    {
      method: 'POST',
      body: JSON.stringify({
        planRevision: published.plan.revision,
        requestId: input.activationRequestId ?? crypto.randomUUID(),
      }),
    },
  );
}

/** Modern callers resolve a linked identity; title recovery is legacy-only and
 * refuses ambiguous labels instead of attaching another session's plan. */
async function resolvePlanObject(
  input: {
    campaignId: string;
    planId?: string;
    sessionId?: string;
    planTitle?: string;
  },
  objects: PrepObjectRecord[],
): Promise<PrepObjectRecord | undefined> {
  let planId = input.planId;
  if (!planId && input.sessionId) {
    const detail = await request<{ revision: { data: unknown } }>(
      `/api/campaigns/${input.campaignId}/prep/objects/${input.sessionId}`,
    );
    const data = detail.revision.data;
    if (
      isRecord(data) &&
      isRecord(data.content) &&
      isRecord(data.content.value) &&
      isRecord(data.content.value.nexusStudio) &&
      isRecord(data.content.value.nexusStudio.fields)
    ) {
      const candidate = data.content.value.nexusStudio.fields.planId;
      if (typeof candidate === 'string') planId = candidate;
    }
    if (!planId) return undefined;
  }
  if (planId)
    return objects.find(
      (object) => object.kind === 'session-plan' && object.id === planId,
    );
  const matches = objects.filter(
    (object) =>
      object.kind === 'session-plan' && object.title === input.planTitle,
  );
  if (matches.length > 1)
    throw new Error(
      'Several session plans share this title. Select the linked session plan before continuing.',
    );
  return matches[0];
}
