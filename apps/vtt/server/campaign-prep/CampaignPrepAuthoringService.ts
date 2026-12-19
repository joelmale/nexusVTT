import {
  campaignEntrySchema,
  campaignMapSchema,
  campaignObjectRefKey,
  encounterTemplateDataSchema,
  sceneTemplateSchema,
  sessionPlanSchema,
  type CampaignEntry,
  type CampaignMap,
  type CampaignObjectRef,
  type SceneTemplate,
  type SessionPlan,
} from '@nexus/game-contracts';

import {
  CampaignPrepRevisionConflictError,
  type CampaignPrepRepository,
} from '../repositories/CampaignPrepRepository.js';
import type {
  CampaignPrepObjectKind,
  CampaignPrepObjectRecord,
  CampaignPrepObjectRevisionRecord,
  CampaignPrepObjectStatus,
} from '../repositories/base.js';

type AuthoredPrepObject =
  CampaignEntry | SceneTemplate | SessionPlan | CampaignMap;

type AuthoringRepository = Pick<
  CampaignPrepRepository,
  'addRevision' | 'createObject' | 'getObject' | 'setObjectStatus'
>;

export type CampaignPrepAuthoringErrorCode =
  | 'not-found'
  | 'unsupported-kind'
  | 'invalid-payload'
  | 'identity-mismatch'
  | 'published-payload';

export interface CampaignPrepAuthoringIssue {
  message: string;
  path: string;
}

export class CampaignPrepAuthoringError extends Error {
  constructor(
    public readonly code: CampaignPrepAuthoringErrorCode,
    message: string,
    public readonly issues: CampaignPrepAuthoringIssue[] = [],
  ) {
    super(message);
    this.name = 'CampaignPrepAuthoringError';
  }
}

export interface CreateCampaignPrepObjectRequest {
  campaignId: string;
  kind: CampaignPrepObjectKind;
  data: unknown;
  principalId: string;
  requestId: string;
}

export interface ReviseCampaignPrepObjectRequest {
  campaignId: string;
  objectId: string;
  expectedRevision: number;
  data: unknown;
  principalId: string;
  requestId: string;
}

export interface SetCampaignPrepObjectStatusRequest {
  campaignId: string;
  objectId: string;
  expectedRevision: number;
}

export interface CampaignPrepAuthoringResult {
  data: AuthoredPrepObject;
  object: CampaignPrepObjectRecord;
  revision: CampaignPrepObjectRevisionRecord;
}

function parsePayload(
  kind: CampaignPrepObjectKind,
  input: unknown,
): AuthoredPrepObject {
  const parsed =
    kind === 'scene-template'
      ? sceneTemplateSchema.safeParse(input)
      : kind === 'session-plan'
        ? sessionPlanSchema.safeParse(input)
        : kind === 'campaign-map'
          ? campaignMapSchema.safeParse(input)
          : campaignEntrySchema.safeParse(input);
  if (!parsed.success) {
    throw new CampaignPrepAuthoringError(
      'invalid-payload',
      'Campaign object payload failed contract validation',
      parsed.error.issues.map((issue) => ({
        message: issue.message,
        path: issue.path.length > 0 ? issue.path.join('.') : '$',
      })),
    );
  }

  if ('kind' in parsed.data && parsed.data.kind !== kind) {
    throw new CampaignPrepAuthoringError(
      'identity-mismatch',
      'Campaign entry kind does not match the object kind',
    );
  }
  if ('status' in parsed.data && parsed.data.status !== 'draft') {
    throw new CampaignPrepAuthoringError(
      'published-payload',
      'Authoring writes may only save draft session plans',
    );
  }
  if (
    kind === 'encounter' &&
    'content' in parsed.data &&
    parsed.data.content.format === 'lexical'
  ) {
    const value = parsed.data.content.value;
    if (
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      'nexusStudio' in value
    ) {
      const studio = (value as Record<string, unknown>).nexusStudio;
      if (
        typeof studio === 'object' &&
        studio !== null &&
        !Array.isArray(studio) &&
        'fields' in studio
      ) {
        const fields = (studio as Record<string, unknown>).fields;
        if (fields !== undefined && fields !== null) {
          const fieldsParsed = encounterTemplateDataSchema.safeParse(fields);
          if (!fieldsParsed.success) {
            throw new CampaignPrepAuthoringError(
              'invalid-payload',
              'Encounter nexusStudio.fields failed contract validation',
              fieldsParsed.error.issues.map((issue) => ({
                message: issue.message,
                path: [
                  'content',
                  'value',
                  'nexusStudio',
                  'fields',
                  ...issue.path,
                ].join('.'),
              })),
            );
          }
        }
      }
    }
  }
  return parsed.data;
}

function objectTitle(data: AuthoredPrepObject): string {
  return 'name' in data ? data.name : data.title;
}

function sessionStepReferences(plan: SessionPlan): CampaignObjectRef[] {
  return plan.steps.flatMap((step): CampaignObjectRef[] => {
    switch (step.type) {
      case 'open-entry':
        return [step.entryRef];
      case 'activate-scene':
        return [step.sceneTemplateRef];
      case 'deploy-encounter':
        return [{ target: 'definition', ref: step.encounterRef }];
      case 'share-handout':
        return [step.assetRef];
      case 'reminder':
        return [];
    }
  });
}

function mapDependencies(map: CampaignMap): CampaignObjectRef[] {
  const pinRefs = map.pins.flatMap((pin) => pin.linkedObjectRefs);
  return [map.imageAssetRef, ...pinRefs];
}

function objectDependencies(data: AuthoredPrepObject): CampaignObjectRef[] {
  const references =
    'links' in data
      ? data.links
      : 'backgroundAssetRef' in data
        ? [data.backgroundAssetRef]
        : 'imageAssetRef' in data
          ? mapDependencies(data)
          : [...data.dependencies, ...sessionStepReferences(data)];
  const seen = new Set<string>();
  return references.filter((reference) => {
    const key = campaignObjectRefKey(reference);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function assertIdentity(
  data: AuthoredPrepObject,
  campaignId: string,
  objectId: string,
  revision: number,
): void {
  if (
    data.campaignId !== campaignId ||
    data.id !== objectId ||
    data.revision !== revision
  ) {
    throw new CampaignPrepAuthoringError(
      'identity-mismatch',
      'Payload identity or revision does not match the requested campaign object',
    );
  }
}

export class CampaignPrepAuthoringService {
  constructor(private readonly repository: AuthoringRepository) {}

  async create(
    request: CreateCampaignPrepObjectRequest,
  ): Promise<CampaignPrepAuthoringResult> {
    const data = parsePayload(request.kind, request.data);
    assertIdentity(data, request.campaignId, data.id, 1);
    const saved = await this.repository.createObject(
      {
        id: data.id,
        campaignId: request.campaignId,
        kind: request.kind,
        title: objectTitle(data),
        status: 'draft',
        createdBy: request.principalId,
      },
      {
        revision: data.revision,
        schemaVersion: data.schemaVersion,
        data,
        dependencies: objectDependencies(data),
        createdBy: request.principalId,
        requestId: request.requestId,
      },
    );
    return { data, ...saved };
  }

  async revise(
    request: ReviseCampaignPrepObjectRequest,
  ): Promise<CampaignPrepAuthoringResult> {
    const object = await this.repository.getObject(
      request.campaignId,
      request.objectId,
    );
    if (!object) {
      throw new CampaignPrepAuthoringError(
        'not-found',
        `Campaign object ${request.objectId} was not found`,
      );
    }
    if (object.currentRevision !== request.expectedRevision) {
      throw new CampaignPrepRevisionConflictError(
        request.objectId,
        request.expectedRevision,
      );
    }

    const data = parsePayload(object.kind, request.data);
    assertIdentity(
      data,
      request.campaignId,
      request.objectId,
      request.expectedRevision + 1,
    );
    const saved = await this.repository.addRevision(
      request.campaignId,
      request.objectId,
      request.expectedRevision,
      {
        revision: data.revision,
        schemaVersion: data.schemaVersion,
        data,
        dependencies: objectDependencies(data),
        createdBy: request.principalId,
        requestId: request.requestId,
        title: objectTitle(data),
        status: 'draft',
      },
    );
    return { data, ...saved };
  }

  /** Soft delete: marks the object archived without creating a revision. */
  async archive(
    request: SetCampaignPrepObjectStatusRequest,
  ): Promise<{ object: CampaignPrepObjectRecord }> {
    return this.setStatus(request, 'archived');
  }

  /** Reverses archive(); restored objects return as drafts. */
  async restore(
    request: SetCampaignPrepObjectStatusRequest,
  ): Promise<{ object: CampaignPrepObjectRecord }> {
    return this.setStatus(request, 'draft');
  }

  /** Marks the object retired without creating a revision. */
  async retire(
    request: SetCampaignPrepObjectStatusRequest,
  ): Promise<{ object: CampaignPrepObjectRecord }> {
    return this.setStatus(request, 'retired');
  }

  /** Retires an object by campaignId and objectId (with optional expectedRevision). */
  async retireObject(
    campaignId: string,
    objectId: string,
    _actorUserId?: string,
    expectedRevision?: number,
  ): Promise<{ object: CampaignPrepObjectRecord }> {
    if (expectedRevision !== undefined) {
      return this.setStatus(
        { campaignId, objectId, expectedRevision },
        'retired',
      );
    }
    const object = await this.repository.getObject(campaignId, objectId);
    if (!object) {
      throw new CampaignPrepAuthoringError(
        'not-found',
        `Campaign object ${objectId} was not found`,
      );
    }
    return this.setStatus(
      {
        campaignId,
        objectId,
        expectedRevision: object.currentRevision,
      },
      'retired',
    );
  }

  private async setStatus(
    request: SetCampaignPrepObjectStatusRequest,
    status: CampaignPrepObjectStatus,
  ): Promise<{ object: CampaignPrepObjectRecord }> {
    const object = await this.repository.getObject(
      request.campaignId,
      request.objectId,
    );
    if (!object) {
      throw new CampaignPrepAuthoringError(
        'not-found',
        `Campaign object ${request.objectId} was not found`,
      );
    }
    if (object.currentRevision !== request.expectedRevision) {
      throw new CampaignPrepRevisionConflictError(
        request.objectId,
        request.expectedRevision,
      );
    }
    const updated = await this.repository.setObjectStatus(
      request.campaignId,
      request.objectId,
      request.expectedRevision,
      status,
    );
    if (!updated) {
      throw new CampaignPrepRevisionConflictError(
        request.objectId,
        request.expectedRevision,
      );
    }
    return { object: updated };
  }
}
