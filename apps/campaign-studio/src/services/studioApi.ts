import { campaignObjectRefKey, type CampaignObjectRef } from '@nexus/game-contracts';
import { ensureSession } from './campaign-prep-api';

export interface MaterializedEncounterRef {
  encounterRef: {
    kind: 'encounter';
    id: string;
    revision: number;
  };
  monsterCount: number;
  created: boolean;
}

export interface EncounterMonsterStats {
  key: string;
  name: string;
  cr: string;
  ac: number;
  hp: number;
  speed: number;
  abilities: number[];
}

export interface ActiveSessionPlanResult {
  activation: {
    id: string;
    campaignId: string;
    sessionPlanId: string;
    sessionPlanRevision: number;
    status: 'active' | 'completed' | 'abandoned';
    currentStepIndex: number;
    stepStates: Record<string, unknown>;
  };
  plan: {
    id: string;
    campaignId: string;
    title: string;
    revision: number;
    steps: Array<{
      id: string;
      title: string;
      type: string;
      track?: 'main' | 'parallel';
      [key: string]: unknown;
    }>;
  };
}

export interface CommandExecutionResult {
  success: boolean;
  duplicate?: boolean;
  error?: string;
  receipt?: Record<string, unknown>;
}

export class StudioApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'StudioApiError';
    this.status = status;
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });

  const body = (await response.json().catch(() => null)) as unknown;

  if (!response.ok) {
    const message =
      isRecord(body) && typeof body.error === 'string'
        ? body.error
        : `Request failed with status ${response.status}`;
    const code =
      isRecord(body) && typeof body.code === 'string' ? body.code : undefined;
    throw new StudioApiError(message, response.status, code);
  }

  return body as T;
}

/**
 * Materializes an authored encounter into pinned library definitions.
 */
export async function materializeEncounter(
  campaignId: string,
  objectId: string,
  monsters?: EncounterMonsterStats[],
): Promise<MaterializedEncounterRef> {
  const path = `/api/campaigns/${encodeURIComponent(campaignId)}/prep/encounters/${encodeURIComponent(objectId)}/materialize`;
  return apiRequest<MaterializedEncounterRef>(path, {
    method: 'POST',
    body: JSON.stringify({ monsters: monsters ?? [] }),
  });
}

/**
 * Fetches the currently active session plan activation for a campaign, if one exists.
 */
export async function getActiveSessionPlan(
  campaignId: string,
  sessionId?: string,
): Promise<ActiveSessionPlanResult | null> {
  const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
  const path = `/api/campaigns/${encodeURIComponent(campaignId)}/session-plans/active${query}`;

  try {
    return await apiRequest<ActiveSessionPlanResult>(path, { method: 'GET' });
  } catch (err) {
    if (err instanceof StudioApiError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

/**
 * Deploys an encounter directly to a scene table via the authoritative DeployEncounter domain command.
 */
export async function deployEncounterToTable(
  campaignId: string,
  templateRef: { kind: 'encounter'; id: string; revision: number },
  sceneId: string,
  options?: {
    anchorPosition?: { x: number; y: number };
    hiddenFromPlayers?: boolean;
    issuerUserId?: string;
  },
): Promise<CommandExecutionResult> {
  const issuerUserId =
    options?.issuerUserId || (await ensureSession()).id;
  const commandId =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  const command = {
    commandId,
    protocolVersion: '1.0',
    campaignId,
    issuerUserId,
    timestamp: new Date().toISOString(),
    expectedActorVersions: {},
    payload: {
      type: 'DeployEncounter',
      templateRef,
      sceneId,
      anchorPosition: options?.anchorPosition ?? { x: 0, y: 0 },
      hiddenFromPlayers: options?.hiddenFromPlayers ?? false,
    },
  };

  const path = `/api/campaigns/${encodeURIComponent(campaignId)}/commands`;
  return await apiRequest<CommandExecutionResult>(path, {
    method: 'POST',
    body: JSON.stringify(command),
  });
}

/**
 * Adds an encounter beat as a deploy-encounter step to a session plan object.
 */
export async function addEncounterBeatToSessionPlan(
  campaignId: string,
  sessionPlanId: string,
  encounterId: string,
  encounterTitle: string,
  monsters?: EncounterMonsterStats[],
): Promise<{ success: boolean; stepId: string; encounterRef: MaterializedEncounterRef['encounterRef'] }> {
  const materialized = await materializeEncounter(campaignId, encounterId, monsters);

  const stepId =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `step-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  const planObjPath = `/api/campaigns/${encodeURIComponent(campaignId)}/prep/objects/${encodeURIComponent(sessionPlanId)}`;
  const planRecord = await apiRequest<{
    object: { currentRevision: number; id: string; kind?: string };
    revision?: { data?: Record<string, unknown> };
  }>(planObjPath, { method: 'GET' });

  if (planRecord.object.kind && planRecord.object.kind !== 'session-plan') {
    throw new StudioApiError('Selected object is not a session plan.', 400);
  }

  const existingData = isRecord(planRecord.revision?.data)
    ? planRecord.revision.data
    : {};
  const existingSteps = Array.isArray(existingData.steps)
    ? existingData.steps
    : [];
  const existingDependencies = Array.isArray(existingData.dependencies)
    ? (existingData.dependencies as CampaignObjectRef[])
    : [];

  const encounterDep: CampaignObjectRef = {
    target: 'definition',
    ref: materialized.encounterRef,
  };
  const depKeys = new Set(existingDependencies.map(campaignObjectRefKey));
  const nextDependencies = depKeys.has(campaignObjectRefKey(encounterDep))
    ? existingDependencies
    : [...existingDependencies, encounterDep];

  const newStep = {
    id: stepId,
    title: `Deploy: ${encounterTitle}`,
    type: 'deploy-encounter' as const,
    estimatedMinutes: 20,
    visibility: 'dm-only' as const,
    track: 'main' as const,
    encounterRef: materialized.encounterRef,
  };

  const nextRevision = planRecord.object.currentRevision + 1;
  const now = new Date().toISOString();
  const nextData = {
    ...existingData,
    id: sessionPlanId,
    campaignId,
    schemaVersion: 1,
    revision: nextRevision,
    updatedAt: now,
    steps: [...existingSteps, newStep],
    dependencies: nextDependencies,
  };

  await apiRequest(planObjPath, {
    method: 'PUT',
    body: JSON.stringify({
      expectedRevision: planRecord.object.currentRevision,
      requestId:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `req-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      data: nextData,
    }),
  });

  return {
    success: true,
    stepId,
    encounterRef: materialized.encounterRef,
  };
}
