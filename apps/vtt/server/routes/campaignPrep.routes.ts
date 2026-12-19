import { Router, type Request, type Response } from 'express';
import { BackupError } from '../campaign-prep/studioBackup.js';
import {
  campaignEntryKindSchema,
  campaignEntrySchema,
  campaignObjectStatusSchema,
  sessionPlanSchema,
  studioOutcomeSchema,
} from '@nexus/game-contracts';

import type { DatabaseService } from '../database.js';
import {
  CampaignPrepAuthoringError,
  type CampaignPrepAuthoringResult,
} from '../campaign-prep/CampaignPrepAuthoringService.js';
import { requireAuthenticatedNonGuest } from '../middleware/assetWriteGuard.js';
import {
  CampaignPrepRevisionConflictError,
  SessionPlanActivationError,
} from '../repositories/CampaignPrepRepository.js';
import type {
  CampaignPrepObjectKind,
  CampaignPrepObjectRecord,
  CampaignPrepObjectStatus,
  CampaignRole,
} from '../repositories/base.js';
import {
  EncounterMaterializationError,
  EncounterMaterializer,
} from '../campaign-prep/EncounterMaterializer.js';
import { resolveCampaignAssetMetadata } from './handoutAssetUrl.js';
import { SessionPlanEncounterDeployer } from '../campaign-prep/SessionPlanEncounterDeployer.js';
import {
  SessionPlanPublishingError,
  type PublishSessionPlanResult,
} from '../campaign-prep/SessionPlanPublishingService.js';

type CampaignPrepDatabase = Pick<
  DatabaseService,
  'campaigns' | 'campaignPrep'
> &
  Partial<
    Pick<
      DatabaseService,
      'commandReceipts' | 'domainCommands' | 'libraryObjects'
    >
  >;

interface SessionPlanPublisher {
  publish(request: {
    campaignId: string;
    planId: string;
    expectedRevision: number;
    principalId: string;
    requestId: string;
    proposedPlan?: unknown;
  }): Promise<PublishSessionPlanResult>;
}

interface CampaignPrepAuthor {
  create(request: {
    campaignId: string;
    kind: CampaignPrepObjectKind;
    data: unknown;
    principalId: string;
    requestId: string;
  }): Promise<CampaignPrepAuthoringResult>;
  revise(request: {
    campaignId: string;
    objectId: string;
    expectedRevision: number;
    data: unknown;
    principalId: string;
    requestId: string;
  }): Promise<CampaignPrepAuthoringResult>;
  archive(request: {
    campaignId: string;
    objectId: string;
    expectedRevision: number;
  }): Promise<{ object: CampaignPrepObjectRecord }>;
  restore(request: {
    campaignId: string;
    objectId: string;
    expectedRevision: number;
  }): Promise<{ object: CampaignPrepObjectRecord }>;
  retire?(request: {
    campaignId: string;
    objectId: string;
    expectedRevision: number;
  }): Promise<{ object: CampaignPrepObjectRecord }>;
  retireObject?(
    campaignId: string,
    objectId: string,
    actorUserId?: string,
    expectedRevision?: number,
  ): Promise<{ object: CampaignPrepObjectRecord }>;
}

export interface CampaignPrepRouterOptions {
  author: CampaignPrepAuthor;
  db: CampaignPrepDatabase;
  publisher: SessionPlanPublisher;
  resolveAssetMetadata?: typeof resolveCampaignAssetMetadata;
}

const OBJECT_KINDS = new Set<CampaignPrepObjectKind>([
  ...campaignEntryKindSchema.options,
  'scene-template',
  'campaign-map',
  'session-plan',
]);

const OBJECT_STATUSES = new Set<CampaignPrepObjectStatus>(
  campaignObjectStatusSchema.options,
);

function routeParameter(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function sessionUserId(req: Request): string | null {
  const user = req.user as { id?: unknown } | undefined;
  return typeof user?.id === 'string' ? user.id : null;
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

function activationErrorStatus(error: SessionPlanActivationError): number {
  switch (error.code) {
    case 'not-found':
      return 404;
    case 'conflict':
      return 409;
    default:
      return 422;
  }
}

function isExpectedRevision(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1;
}

export function createCampaignPrepRouter({
  author,
  db,
  publisher,
  resolveAssetMetadata = resolveCampaignAssetMetadata,
}: CampaignPrepRouterOptions): Router {
  const router = Router();

  /**
   * Prep authoring and publishing are open to the owner and co-DMs. Driving
   * the live table (activating or advancing a run sheet, deploying an
   * encounter) stays with the owner, matching the campaign command route.
   */
  const campaignRoleGuard =
    (allows: (role: CampaignRole, req: Request) => boolean) =>
    async (req: Request, res: Response, next: () => void) => {
      try {
        const userId = sessionUserId(req);
        if (!userId) {
          return res
            .status(401)
            .json({ error: 'User ID not found in session' });
        }

        const campaignId = routeParameter(req.params.campaignId);
        if (!isUuid(campaignId)) {
          return res
            .status(400)
            .json({ error: 'campaignId must be a valid UUID' });
        }
        const access = await db.campaigns.getCampaignAccess(campaignId, userId);
        if (!access) {
          return res.status(404).json({ error: 'Campaign not found' });
        }
        if (!access.role) {
          return res.status(403).json({ error: 'Campaign DM access required' });
        }
        if (!allows(access.role, req)) {
          return res.status(403).json({
            error: 'Only the campaign owner can run the live session plan',
          });
        }
        return next();
      } catch (error) {
        console.error('Campaign DM guard error:', error);
        return res
          .status(500)
          .json({ error: 'Failed to authorize campaign access' });
      }
    };

  router.use(
    '/campaigns/:campaignId/prep',
    requireAuthenticatedNonGuest,
    campaignRoleGuard(() => true),
  );

  router.use(
    '/campaigns/:campaignId/session-plans',
    requireAuthenticatedNonGuest,
    campaignRoleGuard((role, req) => role === 'owner' || req.method === 'GET'),
  );

  router.param('objectId', (_req, res, next, objectId) => {
    if (!isUuid(objectId)) {
      return res.status(400).json({ error: 'objectId must be a valid UUID' });
    }
    return next();
  });

  const ownerOnly = campaignRoleGuard((role) => role === 'owner');
  router.get(
    '/campaigns/:campaignId/prep/backup',
    ownerOnly,
    async (req, res) => {
      try {
        res.set('Cache-Control', 'no-store');
        return res.json(
          await db.campaignPrep.exportStudio(
            routeParameter(req.params.campaignId),
            sessionUserId(req)!,
          ),
        );
      } catch (error) {
        return res.status(422).json({
          error:
            error instanceof BackupError
              ? error.message
              : 'Unable to export campaign.',
        });
      }
    },
  );
  router.post(
    '/campaigns/:campaignId/prep/restore-copy',
    ownerOnly,
    async (req, res) => {
      try {
        return res.json(
          await db.campaignPrep.restoreStudio(req.body, sessionUserId(req)!),
        );
      } catch (error) {
        return res.status(error instanceof BackupError ? 400 : 500).json({
          error:
            error instanceof BackupError
              ? error.message
              : 'Unable to restore campaign.',
        });
      }
    },
  );
  router.post(
    '/campaigns/:campaignId/prep/outcomes',
    ownerOnly,
    async (req, res) => {
      const input = studioOutcomeSchema.safeParse(req.body);
      if (!input.success)
        return res.status(400).json({ error: 'Invalid outcome.' });
      try {
        return res.json(
          await db.campaignPrep.recordStudioOutcome(
            routeParameter(req.params.campaignId),
            sessionUserId(req)!,
            input.data,
          ),
        );
      } catch (error) {
        return res
          .status(
            error instanceof SessionPlanActivationError
              ? activationErrorStatus(error)
              : 500,
          )
          .json({
            error:
              'Could not save outcome. Check the active session and retry.',
          });
      }
    },
  );

  router.get('/campaigns/:campaignId/prep/objects', async (req, res) => {
    const kind =
      typeof req.query.kind === 'string' ? req.query.kind : undefined;
    const status =
      typeof req.query.status === 'string' ? req.query.status : undefined;
    if (kind && !OBJECT_KINDS.has(kind as CampaignPrepObjectKind)) {
      return res.status(400).json({ error: 'Invalid campaign object kind' });
    }
    if (status && !OBJECT_STATUSES.has(status as CampaignPrepObjectStatus)) {
      return res.status(400).json({ error: 'Invalid campaign object status' });
    }

    try {
      const objects = await db.campaignPrep.listObjects(
        routeParameter(req.params.campaignId),
        {
          kind: kind as CampaignPrepObjectKind | undefined,
          status: status as CampaignPrepObjectStatus | undefined,
        },
      );
      return res.json({ objects });
    } catch (error) {
      console.error('Failed to list campaign prep objects:', error);
      return res.status(500).json({ error: 'Failed to list campaign objects' });
    }
  });

  router.put(
    '/campaigns/:campaignId/prep/sessions/:sessionId/authoring',
    async (req, res) => {
      const body = req.body as Record<string, unknown>;
      const session = campaignEntrySchema.safeParse(body.session);
      const plan = sessionPlanSchema.safeParse(body.plan);
      const sessionId = routeParameter(req.params.sessionId);
      if (
        !isUuid(sessionId) ||
        !isUuid(body.requestId) ||
        !session.success ||
        !plan.success ||
        (body.expectedSessionRevision !== undefined &&
          !isExpectedRevision(body.expectedSessionRevision)) ||
        (body.expectedPlanRevision !== undefined &&
          !isExpectedRevision(body.expectedPlanRevision))
      ) {
        return res.status(422).json({
          error:
            'A valid session, authoring plan, request ID and observed revisions are required.',
        });
      }
      try {
        const result = await db.campaignPrep.saveSessionAuthoring({
          campaignId: routeParameter(req.params.campaignId),
          sessionId,
          session: session.data,
          plan: plan.data,
          expectedSessionRevision: body.expectedSessionRevision as
            number | undefined,
          expectedPlanRevision: body.expectedPlanRevision as number | undefined,
          principalId: sessionUserId(req) ?? '',
          requestId: body.requestId,
        });
        return res.json(result);
      } catch (error) {
        if (error instanceof CampaignPrepRevisionConflictError)
          return handleAuthoringError(error, res);
        console.error('Failed to save session authoring:', error);
        return res.status(422).json({
          error:
            'The session plan could not be saved. Check its identity and revision, then retry.',
        });
      }
    },
  );

  router.post('/campaigns/:campaignId/prep/objects', async (req, res) => {
    const body = req.body as {
      data?: unknown;
      kind?: unknown;
      requestId?: unknown;
    };
    if (
      typeof body?.kind !== 'string' ||
      !OBJECT_KINDS.has(body.kind as CampaignPrepObjectKind) ||
      !isUuid(body.requestId)
    ) {
      return res.status(400).json({
        error: 'kind must be valid and requestId must be a UUID',
      });
    }

    try {
      const result = await author.create({
        campaignId: routeParameter(req.params.campaignId),
        kind: body.kind as CampaignPrepObjectKind,
        data: body.data,
        principalId: sessionUserId(req) ?? '',
        requestId: body.requestId,
      });
      return res.status(201).json(result);
    } catch (error) {
      return handleAuthoringError(error, res);
    }
  });

  // Publishes an authored encounter as the library definitions DeployEncounter
  // reads, and returns the pinned definition ref for a deploy-encounter step.
  router.post(
    '/campaigns/:campaignId/prep/encounters/:objectId/materialize',
    async (req, res) => {
      const objectId = routeParameter(req.params.objectId);
      if (!isUuid(objectId)) {
        return res.status(400).json({ error: 'objectId must be a UUID' });
      }
      if (!db.libraryObjects) {
        return res
          .status(501)
          .json({ error: 'Encounter materialization is not configured' });
      }
      try {
        const materializer = new EncounterMaterializer({
          campaignPrep: db.campaignPrep,
          campaigns: db.campaigns,
          libraryObjects: db.libraryObjects,
        });
        const result = await materializer.materialize({
          campaignId: routeParameter(req.params.campaignId),
          objectId,
          principalId: sessionUserId(req) ?? '',
          monsters: (req.body as { monsters?: unknown } | undefined)?.monsters,
        });
        return res.json(result);
      } catch (error) {
        if (error instanceof EncounterMaterializationError) {
          const status =
            error.code === 'not-found'
              ? 404
              : error.code === 'forbidden'
                ? 403
                : 422;
          return res.status(status).json({ error: error.message });
        }
        console.error('Failed to materialize encounter:', error);
        return res
          .status(500)
          .json({ error: 'Failed to materialize encounter' });
      }
    },
  );

  router.get(
    '/campaigns/:campaignId/prep/objects/:objectId',
    async (req, res) => {
      try {
        const campaignId = routeParameter(req.params.campaignId);
        const objectId = routeParameter(req.params.objectId);
        const object = await db.campaignPrep.getObject(campaignId, objectId);
        if (!object) {
          return res.status(404).json({ error: 'Campaign object not found' });
        }
        const requestedRevision =
          req.query.revision === undefined
            ? object.currentRevision
            : Number(req.query.revision);
        if (!Number.isSafeInteger(requestedRevision) || requestedRevision < 1)
          return res
            .status(400)
            .json({ error: 'revision must be a positive integer' });
        const revision = await db.campaignPrep.getRevision(
          object.id,
          requestedRevision,
        );
        if (!revision) {
          return res
            .status(404)
            .json({ error: 'Campaign object revision is missing' });
        }
        return res.json({ object, revision });
      } catch (error) {
        console.error('Failed to load campaign prep object:', error);
        return res
          .status(500)
          .json({ error: 'Failed to load campaign object' });
      }
    },
  );

  router.get(
    '/campaigns/:campaignId/prep/objects/:objectId/revisions',
    async (req, res) => {
      try {
        const campaignId = routeParameter(req.params.campaignId);
        const objectId = routeParameter(req.params.objectId);
        const object = await db.campaignPrep.getObject(campaignId, objectId);
        if (!object) {
          return res.status(404).json({ error: 'Campaign object not found' });
        }
        const revisions = await db.campaignPrep.listRevisions(object.id);
        return res.json({ revisions });
      } catch (error) {
        console.error('Failed to load object revisions:', error);
        return res
          .status(500)
          .json({ error: 'Failed to load object revisions' });
      }
    },
  );

  router.get('/campaigns/:campaignId/prep/pins', async (req, res) => {
    try {
      const campaignId = routeParameter(req.params.campaignId);
      const userId = sessionUserId(req);
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const pinnedObjectIds = await db.campaignPrep.listPinnedObjectIds(
        userId,
        campaignId,
      );
      return res.json({ pinnedObjectIds });
    } catch (error) {
      console.error('Failed to list pinned objects:', error);
      return res.status(500).json({ error: 'Failed to list pinned objects' });
    }
  });

  router.get(
    '/campaigns/:campaignId/prep/assets/:assetId',
    async (req: Request, res: Response) => {
      try {
        const campaignId = routeParameter(req.params.campaignId);
        const assetId = routeParameter(req.params.assetId);
        if (
          !assetId ||
          !/^[a-zA-Z0-9._:-]+$/.test(assetId) ||
          assetId.includes('..')
        ) {
          return res.status(400).json({ error: 'Invalid assetId' });
        }
        const referenced =
          (await db.campaignPrep.isAssetReferencedInCampaign?.(
            campaignId,
            assetId,
          )) ?? false;
        if (!referenced) {
          return res
            .status(404)
            .json({ error: 'Asset is not linked to this campaign.' });
        }
        const members =
          (await db.campaigns.listCampaignMembers?.(campaignId)) ?? [];
        const callerId = sessionUserId(req);
        const candidateUserIds = [
          ...(callerId ? [callerId] : []),
          ...members.map((member) => member.userId),
        ];
        const resolved = await resolveAssetMetadata(candidateUserIds, assetId);
        if (!resolved) {
          return res.status(404).json({ error: 'Campaign asset not found.' });
        }
        return res.json({ assetId, ...resolved });
      } catch (error) {
        console.error('Failed to resolve campaign asset:', error);
        return res
          .status(500)
          .json({ error: 'Failed to resolve campaign asset' });
      }
    },
  );

  router.post(
    '/campaigns/:campaignId/prep/objects/:objectId/pin',
    async (req, res) => {
      try {
        const campaignId = routeParameter(req.params.campaignId);
        const objectId = routeParameter(req.params.objectId);
        const userId = sessionUserId(req);
        if (!userId) {
          return res.status(401).json({ error: 'Unauthorized' });
        }
        const body = req.body as { pinned?: unknown };
        const pinned = typeof body?.pinned === 'boolean' ? body.pinned : true;
        const object = await db.campaignPrep.getObject(campaignId, objectId);
        if (!object) {
          return res.status(404).json({ error: 'Campaign object not found' });
        }
        const isPinned = await db.campaignPrep.togglePin(
          userId,
          object.id,
          pinned,
        );
        return res.json({ ok: true, pinned: isPinned });
      } catch (error) {
        console.error('Failed to toggle object pin:', error);
        return res.status(500).json({ error: 'Failed to toggle object pin' });
      }
    },
  );

  router.put(
    '/campaigns/:campaignId/prep/objects/:objectId',
    async (req, res) => {
      const body = req.body as {
        data?: unknown;
        expectedRevision?: unknown;
        requestId?: unknown;
      };
      if (
        !Number.isInteger(body?.expectedRevision) ||
        (body.expectedRevision as number) < 1 ||
        !isUuid(body.requestId)
      ) {
        return res.status(400).json({
          error:
            'expectedRevision must be positive and requestId must be a UUID',
        });
      }

      try {
        const result = await author.revise({
          campaignId: routeParameter(req.params.campaignId),
          objectId: routeParameter(req.params.objectId),
          expectedRevision: body.expectedRevision as number,
          data: body.data,
          principalId: sessionUserId(req) ?? '',
          requestId: body.requestId,
        });
        return res.json(result);
      } catch (error) {
        return handleAuthoringError(error, res);
      }
    },
  );

  for (const [action, method] of [
    ['archive', 'archive'],
    ['restore', 'restore'],
  ] as const) {
    router.post(
      `/campaigns/:campaignId/prep/objects/:objectId/${action}`,
      async (req: Request, res: Response) => {
        const body = req.body as {
          expectedRevision?: unknown;
          requestId?: unknown;
        };
        if (
          !isExpectedRevision(body?.expectedRevision) ||
          !isUuid(body?.requestId)
        ) {
          return res.status(400).json({
            error:
              'expectedRevision must be positive and requestId must be a UUID',
          });
        }
        try {
          const result = await author[method]({
            campaignId: routeParameter(req.params.campaignId),
            objectId: routeParameter(req.params.objectId),
            expectedRevision: body.expectedRevision,
          });
          return res.json(result);
        } catch (error) {
          return handleAuthoringError(error, res);
        }
      },
    );
  }

  /**
   * Backend lifecycle API-only endpoint (`CSA-61`).
   * Permanently retires a prep object so it can no longer be published or loaded.
   * Campaign Studio currently exposes `/archive` and `/restore` only.
   */
  router.post(
    '/campaigns/:campaignId/prep/objects/:objectId/retire',
    async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as {
        expectedRevision?: unknown;
        requestId?: unknown;
      };
      const campaignId = routeParameter(req.params.campaignId);
      const objectId = routeParameter(req.params.objectId);
      const hasRevisionOrRequest =
        body.expectedRevision !== undefined || body.requestId !== undefined;

      if (hasRevisionOrRequest) {
        if (
          (body.expectedRevision !== undefined &&
            !isExpectedRevision(body.expectedRevision)) ||
          (body.requestId !== undefined && !isUuid(body.requestId))
        ) {
          return res.status(400).json({
            error:
              'expectedRevision must be positive and requestId must be a UUID',
          });
        }
      }

      try {
        if (isExpectedRevision(body.expectedRevision)) {
          if (author.retire) {
            const result = await author.retire({
              campaignId,
              objectId,
              expectedRevision: body.expectedRevision,
            });
            return res.json(result);
          }
          if (author.retireObject) {
            const result = await author.retireObject(
              campaignId,
              objectId,
              sessionUserId(req) ?? undefined,
              body.expectedRevision,
            );
            return res.json(result);
          }
        }
        if (author.retireObject) {
          const result = await author.retireObject(
            campaignId,
            objectId,
            sessionUserId(req) ?? undefined,
          );
          return res.json(result);
        }
        const existing = await db.campaignPrep.getObject(campaignId, objectId);
        if (!existing) {
          return res.status(404).json({ error: 'Campaign object not found' });
        }
        if (author.retire) {
          const result = await author.retire({
            campaignId,
            objectId,
            expectedRevision: existing.currentRevision,
          });
          return res.json(result);
        }
        return res.status(501).json({ error: 'Retire action not configured' });
      } catch (error) {
        return handleAuthoringError(error, res);
      }
    },
  );

  router.post(
    '/campaigns/:campaignId/prep/objects/:objectId/publish',
    async (req: Request, res: Response) => {
      const body = req.body as {
        data?: unknown;
        expectedRevision?: unknown;
        requestId?: unknown;
      };
      const expectedRevision = body?.expectedRevision;
      const requestId = body?.requestId;
      if (
        !Number.isInteger(expectedRevision) ||
        (expectedRevision as number) < 1 ||
        !isUuid(requestId)
      ) {
        return res.status(400).json({
          error:
            'expectedRevision must be positive and requestId must be a UUID',
        });
      }

      try {
        const result = await publisher.publish({
          campaignId: routeParameter(req.params.campaignId),
          planId: routeParameter(req.params.objectId),
          expectedRevision: expectedRevision as number,
          principalId: sessionUserId(req) ?? '',
          requestId,
          proposedPlan: body.data,
        });
        if (!result.published) {
          const unavailable = result.validation.issues.some(
            (issue) => issue.code === 'dependency-unavailable',
          );
          return res.status(unavailable ? 503 : 422).json(result);
        }
        return res.json(result);
      } catch (error) {
        if (error instanceof CampaignPrepRevisionConflictError) {
          return res.status(409).json({
            error: 'Campaign object revision conflict',
            objectId: error.objectId,
            expectedRevision: error.expectedRevision,
          });
        }
        if (error instanceof SessionPlanPublishingError) {
          const status = error.code === 'not-found' ? 404 : 409;
          return res.status(status).json({
            error: error.message,
            code: error.code,
          });
        }
        console.error('Failed to publish session plan:', error);
        return res
          .status(500)
          .json({ error: 'Failed to publish session plan' });
      }
    },
  );

  router.get(
    '/campaigns/:campaignId/prep/backlinks/:objectId',
    async (req, res) => {
      try {
        const campaignId = routeParameter(req.params.campaignId);
        const objectId = routeParameter(req.params.objectId);
        const object = await db.campaignPrep.getObject(campaignId, objectId);
        if (!object) {
          return res.status(404).json({ error: 'Campaign object not found' });
        }
        const links = await db.campaignPrep.getBacklinks({
          target: 'campaign-object',
          campaignId,
          id: objectId,
          revision: object.currentRevision,
        });
        return res.json({ links });
      } catch (error) {
        console.error('Failed to load campaign prep backlinks:', error);
        return res.status(500).json({ error: 'Failed to load backlinks' });
      }
    },
  );

  router.post(
    '/campaigns/:campaignId/session-plans/:planId/activate',
    async (req: Request, res: Response) => {
      const campaignId = routeParameter(req.params.campaignId);
      const planId = routeParameter(req.params.planId);
      const body = req.body as {
        sessionId?: unknown;
        planRevision?: unknown;
        requestId?: unknown;
      };

      if (!isUuid(planId)) {
        return res.status(400).json({ error: 'planId must be a valid UUID' });
      }
      if (!isUuid(body.requestId)) {
        return res.status(400).json({ error: 'requestId must be a UUID' });
      }
      if (
        body.sessionId !== undefined &&
        (typeof body.sessionId !== 'string' ||
          body.sessionId.length < 1 ||
          body.sessionId.length > 64)
      ) {
        return res
          .status(400)
          .json({ error: 'sessionId must be 1-64 characters' });
      }
      if (
        body.planRevision !== undefined &&
        (!Number.isInteger(body.planRevision) ||
          (body.planRevision as number) < 1)
      ) {
        return res
          .status(400)
          .json({ error: 'planRevision must be a positive integer' });
      }

      try {
        let sessionId =
          typeof body.sessionId === 'string' && body.sessionId
            ? body.sessionId
            : undefined;
        if (!sessionId) {
          const campaign = await db.campaigns.getCampaignById(campaignId);
          sessionId = campaign?.lastRoomCode ?? 'default';
        }

        const result = await db.campaignPrep.activateSessionPlan({
          campaignId,
          sessionPlanId: planId,
          planRevision: body.planRevision as number | undefined,
          sessionId,
          activatedBy: sessionUserId(req),
          requestId: body.requestId,
        });

        return res.json(result);
      } catch (error) {
        if (error instanceof SessionPlanActivationError) {
          return res.status(activationErrorStatus(error)).json({
            error: error.message,
            code: error.code,
          });
        }
        console.error('Failed to activate session plan:', error);
        return res
          .status(500)
          .json({ error: 'Failed to activate session plan' });
      }
    },
  );

  router.get(
    '/campaigns/:campaignId/session-plans/active',
    async (req, res) => {
      try {
        const campaignId = routeParameter(req.params.campaignId);
        const sessionId =
          typeof req.query.sessionId === 'string'
            ? req.query.sessionId
            : undefined;
        if (sessionId !== undefined && sessionId.length > 64) {
          return res.status(400).json({ error: 'sessionId is too long' });
        }
        let result = await db.campaignPrep.getActiveSessionPlanActivation(
          campaignId,
          sessionId,
        );
        // Room codes rotate each time the DM relaunches the VTT, so a run
        // activated from Campaign Studio under an earlier code is still the
        // campaign's live run sheet. Fall back to the newest active run.
        if (!result && sessionId) {
          result =
            await db.campaignPrep.getActiveSessionPlanActivation(campaignId);
        }
        if (!result) {
          return res
            .status(404)
            .json({ error: 'No active session plan found' });
        }
        const latestPublishedRevision =
          typeof db.campaignPrep.getLatestPublishedPlanRevision === 'function'
            ? await db.campaignPrep.getLatestPublishedPlanRevision(
                campaignId,
                result.activation.sessionPlanId,
              )
            : null;
        return res.json({
          ...result,
          ...(latestPublishedRevision !== null
            ? { latestPublishedRevision }
            : {}),
        });
      } catch (error) {
        if (error instanceof SessionPlanActivationError)
          return res.status(activationErrorStatus(error)).json({error: error.message});
        console.error('Failed to get active session plan:', error);
        return res
          .status(500)
          .json({ error: 'Failed to get active session plan' });
      }
    },
  );

  router.get(
    '/campaigns/:campaignId/session-plans/activations',
    async (req, res) => {
      try {
        const campaignId = routeParameter(req.params.campaignId);
        const activations =
          typeof db.campaignPrep.listActiveSessionPlanActivations === 'function'
            ? await db.campaignPrep.listActiveSessionPlanActivations(campaignId)
            : [];
        return res.json({ activations });
      } catch (error) {
        console.error('Failed to list active session plan runs:', error);
        return res
          .status(500)
          .json({ error: 'Failed to list active session plan runs' });
      }
    },
  );

  router.get(
    '/campaigns/:campaignId/session-plans/activations/:activationId',
    async (req, res) => {
      const campaignId = routeParameter(req.params.campaignId);
      const activationId = routeParameter(req.params.activationId);
      if (!isUuid(activationId)) {
        return res
          .status(400)
          .json({ error: 'activationId must be a valid UUID' });
      }
      try {
        const result = await db.campaignPrep.getActivation(
          campaignId,
          activationId,
        );
        if (!result) {
          return res
            .status(404)
            .json({ error: 'Session plan activation not found' });
        }
        const latestPublishedRevision =
          typeof db.campaignPrep.getLatestPublishedPlanRevision === 'function'
            ? await db.campaignPrep.getLatestPublishedPlanRevision(
                campaignId,
                result.activation.sessionPlanId,
              )
            : null;
        return res.json({
          ...result,
          ...(latestPublishedRevision !== null
            ? { latestPublishedRevision }
            : {}),
        });
      } catch (error) {
        console.error('Failed to get session plan activation:', error);
        return res
          .status(500)
          .json({ error: 'Failed to get session plan activation' });
      }
    },
  );

  router.patch(
    '/campaigns/:campaignId/session-plans/activations/:activationId/progress',
    async (req, res) => {
      const campaignId = routeParameter(req.params.campaignId);
      const activationId = routeParameter(req.params.activationId);
      const body = req.body as {
        currentStepIndex?: unknown;
        expectedRevision?: unknown;
        stepStates?: unknown;
        status?: unknown;
      };

      if (!isUuid(activationId)) {
        return res
          .status(400)
          .json({ error: 'activationId must be a valid UUID' });
      }
      if (!isExpectedRevision(body.expectedRevision)) {
        return res
          .status(400)
          .json({ error: 'expectedRevision must be a positive integer' });
      }

      if (
        body.currentStepIndex !== undefined &&
        (!Number.isInteger(body.currentStepIndex) ||
          (body.currentStepIndex as number) < 0)
      ) {
        return res
          .status(400)
          .json({ error: 'currentStepIndex must be a non-negative integer' });
      }
      if (
        body.status !== undefined &&
        body.status !== 'active' &&
        body.status !== 'completed' &&
        body.status !== 'abandoned'
      ) {
        return res.status(400).json({ error: 'Invalid status' });
      }

      try {
        const activation =
          await db.campaignPrep.updateSessionPlanActivationProgress({
            campaignId,
            activationId,
            expectedRevision: body.expectedRevision,
            currentStepIndex: body.currentStepIndex as number | undefined,
            stepStates:
              typeof body.stepStates === 'object' && body.stepStates !== null
                ? (body.stepStates as Record<string, unknown>)
                : undefined,
            status: body.status as
              'active' | 'completed' | 'abandoned' | undefined,
          });
        return res.json({ activation });
      } catch (error) {
        if (error instanceof SessionPlanActivationError) {
          return res.status(activationErrorStatus(error)).json({
            error: error.message,
            code: error.code,
          });
        }
        console.error('Failed to update session plan progress:', error);
        return res
          .status(500)
          .json({ error: 'Failed to update session plan progress' });
      }
    },
  );

  router.post(
    '/campaigns/:campaignId/session-plans/activations/:activationId/advance',
    async (req, res) => {
      const campaignId = routeParameter(req.params.campaignId);
      const activationId = routeParameter(req.params.activationId);
      const body = req.body as {
        stepId?: unknown;
        stepIndex?: unknown;
        expectedRevision?: unknown;
      };

      if (!isUuid(activationId)) {
        return res
          .status(400)
          .json({ error: 'activationId must be a valid UUID' });
      }
      if (
        body.expectedRevision !== undefined &&
        !isExpectedRevision(body.expectedRevision)
      ) {
        return res
          .status(400)
          .json({ error: 'expectedRevision must be a positive integer' });
      }

      if (
        typeof body.stepId !== 'string' ||
        !body.stepId ||
        !Number.isInteger(body.stepIndex) ||
        (body.stepIndex as number) < 0
      ) {
        return res.status(400).json({
          error: 'stepId and a non-negative stepIndex are required',
        });
      }

      try {
        const activation = await db.campaignPrep.advanceSessionPlanActivation({
          campaignId,
          activationId,
          stepId: body.stepId,
          stepIndex: body.stepIndex as number,
          completedBy: sessionUserId(req) ?? undefined,
          expectedRevision: body.expectedRevision as number | undefined,
        });
        return res.json({ activation });
      } catch (error) {
        if (error instanceof SessionPlanActivationError) {
          return res.status(activationErrorStatus(error)).json({
            error: error.message,
            code: error.code,
          });
        }
        console.error('Failed to advance session plan:', error);
        return res.status(500).json({
          error: 'Failed to advance session plan',
        });
      }
    },
  );

  router.post(
    '/campaigns/:campaignId/session-plans/activations/:activationId/steps/:stepId/deploy-encounter',
    async (req: Request, res: Response) => {
      const campaignId = routeParameter(req.params.campaignId);
      const activationId = routeParameter(req.params.activationId);
      const stepId = routeParameter(req.params.stepId);
      const body = (req.body ?? {}) as {
        sceneId?: unknown;
        anchorPosition?: { x?: unknown; y?: unknown };
        hiddenFromPlayers?: unknown;
      };

      if (!isUuid(activationId) || !isUuid(stepId)) {
        return res
          .status(400)
          .json({ error: 'activationId and stepId must be valid UUIDs' });
      }
      if (!isUuid(body.sceneId)) {
        return res.status(400).json({ error: 'sceneId must be a UUID' });
      }
      const x = body.anchorPosition?.x ?? 0;
      const y = body.anchorPosition?.y ?? 0;
      if (
        typeof x !== 'number' ||
        typeof y !== 'number' ||
        !Number.isFinite(x) ||
        !Number.isFinite(y)
      ) {
        return res
          .status(400)
          .json({ error: 'anchorPosition must contain finite numbers' });
      }
      if (
        body.hiddenFromPlayers !== undefined &&
        typeof body.hiddenFromPlayers !== 'boolean'
      ) {
        return res
          .status(400)
          .json({ error: 'hiddenFromPlayers must be a boolean' });
      }
      if (!db.commandReceipts || !db.domainCommands) {
        return res.status(503).json({ error: 'Command service unavailable' });
      }

      try {
        const deployer = new SessionPlanEncounterDeployer({
          campaignPrep: db.campaignPrep,
          commandReceipts: db.commandReceipts,
          domainCommands: db.domainCommands,
        });
        const result = await deployer.deploy({
          campaignId,
          activationId,
          stepId,
          principalId: sessionUserId(req) ?? '',
          sceneId: body.sceneId,
          anchorPosition: { x, y },
          hiddenFromPlayers: body.hiddenFromPlayers === true,
        });
        return res.json(result);
      } catch (error) {
        if (error instanceof SessionPlanActivationError) {
          return res.status(activationErrorStatus(error)).json({
            error: error.message,
            code: error.code,
          });
        }
        console.error('Failed to deploy session plan encounter:', error);
        return res
          .status(500)
          .json({ error: 'Failed to deploy session plan encounter' });
      }
    },
  );

  return router;
}

function handleAuthoringError(error: unknown, res: Response): Response {
  if (error instanceof CampaignPrepRevisionConflictError) {
    return res.status(409).json({
      error: 'Campaign object revision conflict',
      objectId: error.objectId,
      expectedRevision: error.expectedRevision,
    });
  }
  if (error instanceof CampaignPrepAuthoringError) {
    const status = error.code === 'not-found' ? 404 : 422;
    return res.status(status).json({
      error: error.message,
      code: error.code,
      issues: error.issues,
    });
  }
  console.error('Failed to save campaign prep object:', error);
  return res.status(500).json({ error: 'Failed to save campaign object' });
}
