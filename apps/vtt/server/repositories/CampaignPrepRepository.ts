import {
  campaignObjectRefKey,
  campaignEntrySchema,
  sessionPlanSchema,
  type CampaignObjectRef,
  type SessionPlan,
} from '@nexus/game-contracts';
import { randomUUID } from 'node:crypto';
import {
  BackupError,
  prepareCopy,
  signBackup,
  verifyBackup,
} from '../campaign-prep/studioBackup.js';
import type { PoolClient } from 'pg';
import { isDeepStrictEqual } from 'node:util';
import type {
  ActiveRunSummary,
  EditedSessionSummary,
  PlannedSessionSummary,
  TablePrepSummary,
} from '../../shared/dashboard.js';

import {
  BaseRepository,
  type CampaignPrepObjectKind,
  type CampaignPrepObjectLinkRecord,
  type CampaignPrepObjectRecord,
  type CampaignPrepObjectRevisionRecord,
  type CampaignPrepObjectStatus,
  type SessionPlanActivationRecord,
  type SessionPlanActivationStatus,
} from './base.js';

export class CampaignPrepRevisionConflictError extends Error {
  constructor(
    public readonly objectId: string,
    public readonly expectedRevision: number,
  ) {
    super(
      `Campaign prep object ${objectId} is no longer at revision ${expectedRevision}`,
    );
    this.name = 'CampaignPrepRevisionConflictError';
  }
}

export class SessionPlanActivationError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'not-found'
      | 'not-ready'
      | 'invalid-revision'
      | 'inactive'
      | 'invalid-step'
      | 'conflict',
  ) {
    super(message);
    this.name = 'SessionPlanActivationError';
  }
}

interface CampaignPrepRevisionInput {
  revision: number;
  schemaVersion: number;
  data: unknown;
  dependencies: CampaignObjectRef[];
  createdBy: string;
  requestId: string;
}

interface CreateCampaignPrepObjectInput {
  id?: string;
  campaignId: string;
  kind: CampaignPrepObjectKind;
  title: string;
  status?: CampaignPrepObjectStatus;
  createdBy: string;
}

interface AddCampaignPrepRevisionInput extends CampaignPrepRevisionInput {
  title?: string;
  status?: CampaignPrepObjectStatus;
}

interface CampaignPrepObjectFilter {
  kind?: CampaignPrepObjectKind;
  status?: CampaignPrepObjectStatus;
}

export interface ActivateSessionPlanInput {
  campaignId: string;
  sessionPlanId: string;
  /** When given, must equal the plan's current (published) revision. */
  planRevision?: number;
  sessionId: string;
  activatedBy?: string | null;
  /** Activation command ID. Replaying it returns the original activation. */
  requestId: string;
}

export interface ActivateSessionPlanResult {
  activation: SessionPlanActivationRecord;
  plan: SessionPlan;
  /** True when `requestId` had already been committed. */
  replayed: boolean;
}

export interface UpdateSessionPlanActivationProgressInput {
  campaignId: string;
  activationId: string;
  /** The activation revision the caller observed. */
  expectedRevision: number;
  currentStepIndex?: number;
  /** Each entry replaces that step's state; other steps are untouched. */
  stepStates?: Record<string, unknown>;
  status?: SessionPlanActivationStatus;
}

export interface AdvanceSessionPlanActivationInput {
  campaignId: string;
  activationId: string;
  stepId: string;
  stepIndex: number;
  completedBy?: string;
  expectedRevision?: number;
}

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === UNIQUE_VIOLATION
  );
}

function mainTrackSteps(plan: SessionPlan): SessionPlan['steps'] {
  return (plan.steps ?? []).filter((step) => step.track !== 'parallel');
}

export interface AssetReference {
  campaignId: string;
  campaignName: string;
  objectId: string;
  kind: CampaignPrepObjectKind;
  title: string;
}

export class CampaignPrepRepository extends BaseRepository {
  /** A session and its one authoring plan commit together. Old revisions used
   * by active runs are never rewritten. The request ID replays a lost reply. */
  async saveSessionAuthoring(input: {
    campaignId: string;
    sessionId: string;
    session: unknown;
    plan: unknown;
    expectedSessionRevision?: number;
    expectedPlanRevision?: number;
    principalId: string;
    requestId: string;
  }): Promise<{
    session: CampaignPrepObjectRecord;
    plan: CampaignPrepObjectRecord;
  }> {
    const session = campaignEntrySchema.parse(input.session);
    const plan = sessionPlanSchema.parse(input.plan);
    const fields = session.content.value as {
      nexusStudio?: { fields?: { planId?: string } };
    };
    if (
      session.id !== input.sessionId ||
      session.campaignId !== input.campaignId ||
      session.kind !== 'session' ||
      plan.campaignId !== input.campaignId ||
      plan.sessionId !== session.id ||
      !plan.authoring ||
      plan.status !== 'draft' ||
      fields.nexusStudio?.fields?.planId !== plan.id
    ) {
      throw new Error('Session authoring identity or plan link is invalid');
    }
    return this.withTransaction(undefined, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `studio-authoring:${input.campaignId}:${session.id}`,
      ]);
      const currentSession = await this.getObject(
        input.campaignId,
        session.id,
        client,
      );
      const currentPlan = await this.getObject(
        input.campaignId,
        plan.id,
        client,
      );
      if (currentPlan) {
        const priorPlan = await this.getRevision(
          plan.id,
          currentPlan.currentRevision,
          client,
        );
        const previous = priorPlan?.data as { sessionId?: string } | undefined;
        if (previous?.sessionId && previous.sessionId !== session.id)
          throw new Error('The plan belongs to another authored session');
      }
      if (currentSession && currentPlan) {
        const prior = await this.getRevision(
          plan.id,
          currentPlan.currentRevision,
          client,
        );
        if (prior?.requestId === input.requestId) {
          const previousSession = await this.getRevision(
            session.id,
            currentSession.currentRevision,
            client,
          );
          if (
            !isDeepStrictEqual(prior.data, plan) ||
            !isDeepStrictEqual(previousSession?.data, session)
          ) {
            throw new Error(
              'The authoring request ID was already used for different data',
            );
          }
          return { session: currentSession, plan: currentPlan };
        }
      }
      const save = async (
        data: typeof session | typeof plan,
        kind: 'session' | 'session-plan',
        current: CampaignPrepObjectRecord | null,
        expected?: number,
      ) => {
        if (
          (current &&
            (current.kind !== kind ||
              current.currentRevision !== expected ||
              current.status === 'archived' ||
              current.status === 'retired')) ||
          (!current && expected !== undefined)
        ) {
          throw new CampaignPrepRevisionConflictError(data.id, expected ?? 0);
        }
        const revision = (expected ?? 0) + 1;
        if (data.revision !== revision)
          throw new Error(
            'Authoring revision must immediately follow the observed revision',
          );
        const payload = {
          revision,
          schemaVersion: data.schemaVersion,
          data,
          dependencies: 'links' in data ? data.links : data.dependencies,
          createdBy: input.principalId,
          requestId: input.requestId,
        };
        return current
          ? this.addRevision(
              input.campaignId,
              data.id,
              expected!,
              { ...payload, title: data.title, status: 'draft' },
              client,
            )
          : this.createObject(
              {
                id: data.id,
                campaignId: input.campaignId,
                kind,
                title: data.title,
                createdBy: input.principalId,
              },
              payload,
              client,
            );
      };
      const savedPlan = await save(
        plan,
        'session-plan',
        currentPlan,
        input.expectedPlanRevision,
      );
      const savedSession = await save(
        session,
        'session',
        currentSession,
        input.expectedSessionRevision,
      );
      return { session: savedSession.object, plan: savedPlan.object };
    });
  }

  /**
   * Non-archived prep objects, in campaigns the user owns, whose current
   * revision points at the asset: by `imageAssetRef.assetId`, or by an
   * `imageUrl` / `imagePath` that contains the asset id (uploads are stored as
   * `users/{userId}/{assetId}.{ext}`).
   */
  async findAssetReferences(
    ownerUserId: string,
    assetId: string,
    client?: PoolClient,
  ): Promise<AssetReference[]> {
    const result = await this.getExecutor(client).query<AssetReference>(
      `SELECT c.id AS "campaignId", c.name AS "campaignName",
              o.id AS "objectId", o.kind, o.title
         FROM campaigns c
         INNER JOIN campaign_objects o
           ON o."campaignId" = c.id AND o.status <> 'archived'
         INNER JOIN campaign_object_revisions r
           ON r."objectId" = o.id AND r.revision = o."currentRevision"
        WHERE c."dmId" = $1
          AND (
            r.data #>> '{imageAssetRef,assetId}' = $2
            OR strpos(COALESCE(r.data ->> 'imageUrl', ''), $2) > 0
            OR strpos(COALESCE(r.data ->> 'imagePath', ''), $2) > 0
          )
        ORDER BY c.name, o.title`,
      [ownerUserId, assetId],
    );
    return result.rows;
  }

  async getObject(
    campaignId: string,
    objectId: string,
    client?: PoolClient,
  ): Promise<CampaignPrepObjectRecord | null> {
    const result = await this.getExecutor(
      client,
    ).query<CampaignPrepObjectRecord>(
      `SELECT * FROM campaign_objects
       WHERE "campaignId" = $1 AND id = $2`,
      [campaignId, objectId],
    );
    return result.rows[0] ?? null;
  }

  async getRevision(
    objectId: string,
    revision: number,
    client?: PoolClient,
  ): Promise<CampaignPrepObjectRevisionRecord | null> {
    const result = await this.getExecutor(
      client,
    ).query<CampaignPrepObjectRevisionRecord>(
      `SELECT * FROM campaign_object_revisions
         WHERE "objectId" = $1 AND revision = $2`,
      [objectId, revision],
    );
    return result.rows[0] ?? null;
  }

  async listRevisions(
    objectId: string,
    client?: PoolClient,
  ): Promise<CampaignPrepObjectRevisionRecord[]> {
    const result = await this.getExecutor(
      client,
    ).query<CampaignPrepObjectRevisionRecord>(
      `SELECT * FROM campaign_object_revisions
         WHERE "objectId" = $1
         ORDER BY revision DESC`,
      [objectId],
    );
    return result.rows;
  }

  async togglePin(
    userId: string,
    objectId: string,
    pinned: boolean,
    client?: PoolClient,
  ): Promise<boolean> {
    const executor = this.getExecutor(client);
    if (pinned) {
      await executor.query(
        `INSERT INTO campaign_object_pins ("userId", "objectId")
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [userId, objectId],
      );
      return true;
    } else {
      await executor.query(
        `DELETE FROM campaign_object_pins
         WHERE "userId" = $1 AND "objectId" = $2`,
        [userId, objectId],
      );
      return false;
    }
  }

  async listPinnedObjectIds(
    userId: string,
    campaignId?: string,
    client?: PoolClient,
  ): Promise<string[]> {
    const executor = this.getExecutor(client);
    if (campaignId) {
      const result = await executor.query<{ objectId: string }>(
        `SELECT p."objectId"
         FROM campaign_object_pins p
         INNER JOIN campaign_objects o ON o.id = p."objectId"
         WHERE p."userId" = $1 AND o."campaignId" = $2`,
        [userId, campaignId],
      );
      return result.rows.map((row) => row.objectId);
    } else {
      const result = await executor.query<{ objectId: string }>(
        `SELECT "objectId" FROM campaign_object_pins WHERE "userId" = $1`,
        [userId],
      );
      return result.rows.map((row) => row.objectId);
    }
  }

  /**
   * Dashboard readiness: live (non-archived) npc/encounter counts, next planned
   * session, recently edited session, latest published plan revision, and
   * active runs per campaign. Read-only.
   */
  async getPrepSummaries(
    campaignIds: string[],
    client?: PoolClient,
  ): Promise<Map<string, TablePrepSummary>> {
    const summaries = new Map<string, TablePrepSummary>();
    if (campaignIds.length === 0) return summaries;
    const executor = this.getExecutor(client);

    const [counts, sessions, publishedRevs, activeRunRows] = await Promise.all([
      executor.query<{
        campaignId: string;
        kind: string;
        count: number;
      }>(
        `SELECT "campaignId", kind, COUNT(*)::int AS count
         FROM campaign_objects
         WHERE "campaignId" = ANY($1::uuid[])
           AND kind IN ('npc', 'encounter') AND status <> 'archived'
         GROUP BY "campaignId", kind`,
        [campaignIds],
      ),
      executor.query<{
        campaignId: string;
        id: string;
        title: string;
        updatedAt: Date;
        fields: unknown;
      }>(
        `SELECT o."campaignId", o.id, o.title, o."updatedAt",
                r.data -> 'content' -> 'value' -> 'nexusStudio' -> 'fields' AS fields
         FROM campaign_objects o
         LEFT JOIN campaign_object_revisions r
           ON r."objectId" = o.id AND r.revision = o."currentRevision"
         WHERE o."campaignId" = ANY($1::uuid[])
           AND o.kind = 'session' AND o.status <> 'archived'
         ORDER BY o."campaignId", o."updatedAt" DESC`,
        [campaignIds],
      ),
      executor.query<{
        campaignId: string;
        latestPublishedRevision: number | null;
      }>(
        `SELECT o."campaignId",
                MAX(
                  COALESCE(
                    r.revision,
                    CASE WHEN o.status = 'ready' THEN o."currentRevision" ELSE NULL END
                  )
                )::int AS "latestPublishedRevision"
         FROM campaign_objects o
         LEFT JOIN campaign_object_revisions r
           ON r."objectId" = o.id
          AND (r.data ->> 'status') = 'ready'
         WHERE o."campaignId" = ANY($1::uuid[])
           AND o.kind = 'session-plan'
           AND o.status <> 'archived'
         GROUP BY o."campaignId"`,
        [campaignIds],
      ),
      executor.query<{
        campaignId: string;
        activationId: string;
        planId: string;
        planTitle: string | null;
        pinnedRevision: number;
        roomCode: string;
        currentBeat: number;
        status: 'active' | 'completed' | 'abandoned';
      }>(
        `SELECT a."campaignId",
                a.id AS "activationId",
                a."sessionPlanId" AS "planId",
                o.title AS "planTitle",
                a."planRevision" AS "pinnedRevision",
                a."sessionId" AS "roomCode",
                a."currentStepIndex" AS "currentBeat",
                a.status
         FROM session_plan_activations a
         LEFT JOIN campaign_objects o ON o.id = a."sessionPlanId"
         WHERE a."campaignId" = ANY($1::uuid[])
           AND a.status = 'active'
         ORDER BY a."createdAt" DESC`,
        [campaignIds],
      ),
    ]);

    const entry = (id: string): TablePrepSummary => {
      let value = summaries.get(id);
      if (!value) {
        value = { npcs: 0, encounters: 0 };
        summaries.set(id, value);
      }
      return value;
    };
    for (const row of counts.rows) {
      const value = entry(row.campaignId);
      if (row.kind === 'npc') value.npcs = row.count;
      else value.encounters = row.count;
    }

    const sessionsByCampaign = new Map<
      string,
      Array<{
        id: string;
        title: string;
        updatedAt: Date;
        number: number;
        status: string;
        plannedDate?: string;
      }>
    >();
    for (const row of sessions.rows) {
      const f =
        row.fields && typeof row.fields === 'object'
          ? (row.fields as Record<string, unknown>)
          : undefined;
      const number =
        typeof f?.number === 'number' && Number.isFinite(f.number)
          ? f.number
          : 1;
      const status = typeof f?.status === 'string' ? f.status : 'draft';
      const plannedDate =
        typeof f?.plannedDate === 'string' && f.plannedDate.trim()
          ? f.plannedDate
          : undefined;
      const list = sessionsByCampaign.get(row.campaignId) ?? [];
      list.push({
        id: row.id,
        title: row.title,
        updatedAt: row.updatedAt,
        number,
        status,
        ...(plannedDate ? { plannedDate } : {}),
      });
      sessionsByCampaign.set(row.campaignId, list);
    }

    const now = Date.now();
    const DAY_MS = 86_400_000;
    for (const [campaignId, list] of sessionsByCampaign) {
      const target = entry(campaignId);
      const newest = list[0];
      if (newest) {
        target.nextSession = newest.title;
        const edited: EditedSessionSummary = {
          id: newest.id,
          title: newest.title,
          updatedAt:
            newest.updatedAt instanceof Date
              ? newest.updatedAt.toISOString()
              : new Date(newest.updatedAt).toISOString(),
        };
        target.recentlyEditedSession = edited;
      }
      // Match Studio's overviewModel.pickUpcomingSession rule exactly:
      // non-complete, earliest plannedDate >= now - 24h, else lowest number.
      const open = list.filter((s) => s.status !== 'complete');
      const upcoming = open
        .map((s) => ({
          s,
          at: s.plannedDate ? Date.parse(s.plannedDate) : Number.NaN,
        }))
        .filter(({ at }) => !Number.isNaN(at) && at >= now - DAY_MS)
        .sort((a, b) => a.at - b.at);
      const picked =
        upcoming[0]?.s ??
        [...open].sort((a, b) => a.number - b.number)[0];
      if (picked) {
        const planned: PlannedSessionSummary = {
          id: picked.id,
          number: picked.number,
          title: picked.title,
          ...(picked.plannedDate ? { plannedDate: picked.plannedDate } : {}),
        };
        target.nextPlannedSession = planned;
      }
    }

    for (const row of publishedRevs.rows) {
      if (
        typeof row.latestPublishedRevision === 'number' &&
        Number.isFinite(row.latestPublishedRevision)
      ) {
        entry(row.campaignId).latestPublishedRevision =
          row.latestPublishedRevision;
      }
    }

    for (const row of activeRunRows.rows) {
      const target = entry(row.campaignId);
      const list = target.activeRuns ?? [];
      const activeRun: ActiveRunSummary = {
        activationId: row.activationId,
        planId: row.planId,
        ...(row.planTitle ? { planTitle: row.planTitle } : {}),
        pinnedRevision: row.pinnedRevision,
        roomCode: row.roomCode,
        currentBeat: row.currentBeat,
        status: row.status,
      };
      list.push(activeRun);
      target.activeRuns = list;
    }

    return summaries;
  }

  async listObjects(
    campaignId: string,
    filter: CampaignPrepObjectFilter = {},
    client?: PoolClient,
  ): Promise<CampaignPrepObjectRecord[]> {
    const conditions = ['"campaignId" = $1'];
    const params: unknown[] = [campaignId];

    if (filter.kind) {
      params.push(filter.kind);
      conditions.push(`kind = $${params.length}`);
    }
    if (filter.status) {
      params.push(filter.status);
      conditions.push(`status = $${params.length}`);
    } else {
      // Archived objects are soft-deleted: hidden unless asked for explicitly.
      conditions.push(`status <> 'archived'`);
    }

    const result = await this.getExecutor(
      client,
    ).query<CampaignPrepObjectRecord>(
      `SELECT * FROM campaign_objects
       WHERE ${conditions.join(' AND ')}
       ORDER BY "updatedAt" DESC`,
      params,
    );
    return result.rows;
  }

  /**
   * Compare-and-swap status change that does not create a new revision. Used
   * for archive/restore (soft delete). Returns null on revision mismatch or
   * when the object does not exist.
   */
  async setObjectStatus(
    campaignId: string,
    objectId: string,
    expectedRevision: number,
    status: CampaignPrepObjectStatus,
    client?: PoolClient,
  ): Promise<CampaignPrepObjectRecord | null> {
    const result = await this.getExecutor(
      client,
    ).query<CampaignPrepObjectRecord>(
      `UPDATE campaign_objects
         SET status = $4, "updatedAt" = NOW()
       WHERE "campaignId" = $1
         AND id = $2
         AND "currentRevision" = $3
       RETURNING *`,
      [campaignId, objectId, expectedRevision, status],
    );
    return result.rows[0] ?? null;
  }

  async getBacklinks(
    reference: CampaignObjectRef,
    client?: PoolClient,
  ): Promise<CampaignPrepObjectLinkRecord[]> {
    const result = await this.getExecutor(
      client,
    ).query<CampaignPrepObjectLinkRecord>(
      `SELECT links.* FROM campaign_object_links links
         INNER JOIN campaign_objects objects
           ON objects.id = links."sourceObjectId"
          AND objects."currentRevision" = links."sourceRevision"
         WHERE links."targetKey" = $1
           AND objects.status <> 'archived'
         ORDER BY links."createdAt" DESC`,
      [campaignObjectRefKey(reference)],
    );
    return result.rows;
  }

  async createObject(
    object: CreateCampaignPrepObjectInput,
    revision: CampaignPrepRevisionInput,
    client?: PoolClient,
  ): Promise<{
    object: CampaignPrepObjectRecord;
    revision: CampaignPrepObjectRevisionRecord;
  }> {
    return this.withTransaction(client, async (executor) => {
      let objectResult;
      try {
        objectResult = await executor.query<CampaignPrepObjectRecord>(
          object.id
            ? `INSERT INTO campaign_objects
                 (id, "campaignId", kind, title, "currentRevision", status, "createdBy", "updatedBy")
               VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
               RETURNING *`
            : `INSERT INTO campaign_objects
                 ("campaignId", kind, title, "currentRevision", status, "createdBy", "updatedBy")
               VALUES ($1, $2, $3, $4, $5, $6, $6)
               RETURNING *`,
          object.id
            ? [
                object.id,
                object.campaignId,
                object.kind,
                object.title,
                revision.revision,
                object.status ?? 'draft',
                object.createdBy,
              ]
            : [
                object.campaignId,
                object.kind,
                object.title,
                revision.revision,
                object.status ?? 'draft',
                object.createdBy,
              ],
        );
      } catch (error) {
        if (
          isUniqueViolation(error) &&
          (error as { constraint?: unknown }).constraint ===
            'campaign_objects_pkey'
        ) {
          throw new CampaignPrepRevisionConflictError(object.id ?? '', 0);
        }
        throw error;
      }
      const createdObject = objectResult.rows[0];
      const createdRevision = await this.insertRevision(
        createdObject.id,
        revision,
        executor,
      );
      await this.insertLinks(
        createdObject.id,
        revision.revision,
        revision.dependencies,
        executor,
      );

      return { object: createdObject, revision: createdRevision };
    });
  }

  async addRevision(
    campaignId: string,
    objectId: string,
    expectedRevision: number,
    revision: AddCampaignPrepRevisionInput,
    client?: PoolClient,
  ): Promise<{
    object: CampaignPrepObjectRecord;
    revision: CampaignPrepObjectRevisionRecord;
  }> {
    if (revision.revision !== expectedRevision + 1) {
      throw new Error(
        'The new revision must immediately follow the expected revision',
      );
    }

    return this.withTransaction(client, async (executor) => {
      const objectResult = await executor.query<CampaignPrepObjectRecord>(
        `UPDATE campaign_objects
         SET "currentRevision" = $3,
             title = COALESCE($4, title),
             status = COALESCE($5, status),
             "updatedBy" = $6,
             "updatedAt" = NOW()
         WHERE "campaignId" = $1
           AND id = $2
           AND "currentRevision" = $7
         RETURNING *`,
        [
          campaignId,
          objectId,
          revision.revision,
          revision.title ?? null,
          revision.status ?? null,
          revision.createdBy,
          expectedRevision,
        ],
      );
      const updatedObject = objectResult.rows[0];
      if (!updatedObject) {
        throw new CampaignPrepRevisionConflictError(objectId, expectedRevision);
      }

      const createdRevision = await this.insertRevision(
        objectId,
        revision,
        executor,
      );
      await this.insertLinks(
        objectId,
        revision.revision,
        revision.dependencies,
        executor,
      );

      return { object: updatedObject, revision: createdRevision };
    });
  }

  /**
   * Pins a published plan revision to a live session in one transaction.
   *
   * The activation row doubles as the command receipt: replaying the same
   * `requestId` returns it unchanged instead of restarting the run. A new
   * `requestId` for the same session is an explicit restart that completes
   * the prior run. Activations of one campaign session are serialized so at
   * most one stays active (also enforced by a partial unique index).
   */
  async activateSessionPlan(
    input: ActivateSessionPlanInput,
    client?: PoolClient,
  ): Promise<ActivateSessionPlanResult> {
    return this.withTransaction(client, async (executor) => {
      await executor.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `session-plan-activation:${input.campaignId}:${input.sessionId}`,
      ]);

      const replay = await executor.query<SessionPlanActivationRecord>(
        `SELECT * FROM session_plan_activations
         WHERE "campaignId" = $1 AND "requestId" = $2`,
        [input.campaignId, input.requestId],
      );
      const existing = replay.rows[0];
      if (existing) {
        if (
          existing.sessionPlanId !== input.sessionPlanId ||
          existing.sessionId !== input.sessionId ||
          (input.planRevision !== undefined &&
            existing.planRevision !== input.planRevision)
        ) {
          throw new SessionPlanActivationError(
            `Activation request ${input.requestId} was already used for a different plan or session`,
            'conflict',
          );
        }
        const pinned = await this.getRevision(
          existing.sessionPlanId,
          existing.planRevision,
          executor,
        );
        if (!pinned) {
          throw new SessionPlanActivationError(
            `Session plan revision ${existing.planRevision} does not exist`,
            'invalid-revision',
          );
        }
        return {
          activation: existing,
          plan: pinned.data as SessionPlan,
          replayed: true,
        };
      }

      const object = await this.getObject(
        input.campaignId,
        input.sessionPlanId,
        executor,
      );
      if (!object || object.kind !== 'session-plan') {
        throw new SessionPlanActivationError(
          `Session plan ${input.sessionPlanId} not found in campaign ${input.campaignId}`,
          'not-found',
        );
      }
      if (object.status !== 'ready') {
        throw new SessionPlanActivationError(
          `Session plan ${input.sessionPlanId} is currently ${object.status}; only ready plans can be activated`,
          'not-ready',
        );
      }
      // Only the current revision of a ready plan passed publish validation;
      // earlier revisions may be unvalidated drafts.
      if (
        input.planRevision !== undefined &&
        input.planRevision !== object.currentRevision
      ) {
        throw new SessionPlanActivationError(
          `Session plan ${input.sessionPlanId} is published at revision ${object.currentRevision}, not ${input.planRevision}`,
          'conflict',
        );
      }

      const revisionNumber = object.currentRevision;
      const revision = await this.getRevision(
        object.id,
        revisionNumber,
        executor,
      );
      if (!revision) {
        throw new SessionPlanActivationError(
          `Session plan ${input.sessionPlanId} revision ${revisionNumber} does not exist`,
          'invalid-revision',
        );
      }

      // A new activation command for this session restarts the run.
      await executor.query(
        `UPDATE session_plan_activations
         SET status = 'completed',
             "completedAt" = COALESCE("completedAt", NOW()),
             revision = revision + 1,
             "updatedAt" = NOW()
         WHERE "campaignId" = $1 AND "sessionId" = $2 AND status = 'active'`,
        [input.campaignId, input.sessionId],
      );

      let inserted;
      try {
        inserted = await executor.query<SessionPlanActivationRecord>(
          `INSERT INTO session_plan_activations
             ("campaignId", "sessionPlanId", "planRevision", "sessionId", "currentStepIndex", status, "stepStates", "activatedBy", "requestId")
           VALUES ($1, $2, $3, $4, 0, 'active', '{}'::jsonb, $5, $6)
           RETURNING *`,
          [
            input.campaignId,
            input.sessionPlanId,
            revisionNumber,
            input.sessionId,
            input.activatedBy ?? null,
            input.requestId,
          ],
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new SessionPlanActivationError(
            'Another activation for this session or request committed concurrently',
            'conflict',
          );
        }
        throw error;
      }

      return {
        activation: inserted.rows[0],
        plan: revision.data as SessionPlan,
        replayed: false,
      };
    });
  }

  async getActiveSessionPlanActivation(
    campaignId: string,
    sessionId?: string,
    client?: PoolClient,
  ): Promise<{
    activation: SessionPlanActivationRecord;
    plan: SessionPlan;
  } | null> {
    const executor = this.getExecutor(client);
    let query = `SELECT * FROM session_plan_activations WHERE "campaignId" = $1 AND status = 'active'`;
    const params: unknown[] = [campaignId];
    if (sessionId) {
      params.push(sessionId);
      query += ` AND "sessionId" = $2`;
    }
    query += sessionId ? ' LIMIT 1' : ' LIMIT 2';

    const result = await executor.query<SessionPlanActivationRecord>(
      query,
      params,
    );
    if (!sessionId && result.rows.length > 1)
      throw new SessionPlanActivationError('Multiple active runs. Select the connected table.', 'conflict');
    const activation = result.rows[0];
    if (!activation) return null;

    const revision = await this.getRevision(
      activation.sessionPlanId,
      activation.planRevision,
      client,
    );
    if (!revision) return null;

    return {
      activation,
      plan: revision.data as SessionPlan,
    };
  }

  async getActivation(
    campaignId: string,
    activationId: string,
    client?: PoolClient,
  ): Promise<{
    activation: SessionPlanActivationRecord;
    plan: SessionPlan;
  } | null> {
    const executor = this.getExecutor(client);
    const result = await executor.query<SessionPlanActivationRecord>(
      `SELECT * FROM session_plan_activations WHERE id = $1 AND "campaignId" = $2`,
      [activationId, campaignId],
    );
    const activation = result.rows[0];
    if (!activation) return null;

    const revision = await this.getRevision(
      activation.sessionPlanId,
      activation.planRevision,
      client,
    );
    if (!revision) return null;

    return {
      activation,
      plan: revision.data as SessionPlan,
    };
  }

  async listActiveSessionPlanActivations(
    campaignId: string,
    client?: PoolClient,
  ): Promise<
    Array<{
      activation: SessionPlanActivationRecord;
      planTitle: string | null;
      latestPublishedRevision: number | null;
    }>
  > {
    const executor = this.getExecutor(client);
    const result = await executor.query<
      SessionPlanActivationRecord & {
        planTitle: string | null;
        latestPublishedRevision: number | null;
      }
    >(
      `SELECT a.*,
              o.title AS "planTitle",
              COALESCE(
                (SELECT MAX(r.revision)::int
                   FROM campaign_object_revisions r
                  WHERE r."objectId" = a."sessionPlanId"
                    AND (r.data ->> 'status') = 'ready'),
                CASE WHEN o.status = 'ready' THEN o."currentRevision" ELSE NULL END
              ) AS "latestPublishedRevision"
       FROM session_plan_activations a
       LEFT JOIN campaign_objects o ON o.id = a."sessionPlanId"
       WHERE a."campaignId" = $1 AND a.status = 'active'
       ORDER BY a."createdAt" DESC`,
      [campaignId],
    );
    return result.rows.map((row) => {
      const { planTitle, latestPublishedRevision, ...activation } = row;
      return {
        activation,
        planTitle,
        latestPublishedRevision:
          typeof latestPublishedRevision === 'number'
            ? latestPublishedRevision
            : null,
      };
    });
  }

  async getLatestPublishedPlanRevision(
    campaignId: string,
    planId: string,
    client?: PoolClient,
  ): Promise<number | null> {
    const executor = this.getExecutor(client);
    const result = await executor.query<{ latestPublishedRevision: number | null }>(
      `SELECT COALESCE(
                (SELECT MAX(r.revision)::int
                   FROM campaign_object_revisions r
                  WHERE r."objectId" = o.id
                    AND (r.data ->> 'status') = 'ready'),
                CASE WHEN o.status = 'ready' THEN o."currentRevision" ELSE NULL END
              ) AS "latestPublishedRevision"
       FROM campaign_objects o
       WHERE o.id = $1 AND o."campaignId" = $2 AND o.status <> 'archived'`,
      [planId, campaignId],
    );
    const val = result.rows[0]?.latestPublishedRevision;
    return typeof val === 'number' && Number.isFinite(val) ? val : null;
  }

  async updateSessionPlanActivationProgress(
    input: UpdateSessionPlanActivationProgressInput,
    client?: PoolClient,
  ): Promise<SessionPlanActivationRecord> {
    return this.withTransaction(client, async (executor) => {
      const activation = await this.lockActivation(
        input.campaignId,
        input.activationId,
        executor,
      );
      if (activation.revision !== input.expectedRevision) {
        throw new SessionPlanActivationError(
          `Session plan activation ${input.activationId} is at revision ${activation.revision}, not ${input.expectedRevision}`,
          'conflict',
        );
      }

      if (input.currentStepIndex !== undefined) {
        const revision = await this.getRevision(
          activation.sessionPlanId,
          activation.planRevision,
          executor,
        );
        if (!revision) {
          throw new SessionPlanActivationError(
            `Session plan revision ${activation.planRevision} does not exist`,
            'invalid-revision',
          );
        }
        const stepCount = mainTrackSteps(revision.data as SessionPlan).length;
        if (input.currentStepIndex >= Math.max(stepCount, 1)) {
          throw new SessionPlanActivationError(
            `Step index ${input.currentStepIndex} is outside the plan's ${stepCount} main steps`,
            'invalid-step',
          );
        }
      }

      if (input.status === 'active' && activation.status !== 'active') {
        const competing = await executor.query<{ id: string }>(
          `SELECT id FROM session_plan_activations
           WHERE "campaignId" = $1 AND "sessionId" = $2
             AND status = 'active' AND id <> $3
           LIMIT 1`,
          [input.campaignId, activation.sessionId, activation.id],
        );
        if (competing.rows[0]) {
          throw new SessionPlanActivationError(
            'Another session plan is already active for this session',
            'conflict',
          );
        }
      }

      const result = await executor.query<SessionPlanActivationRecord>(
        `UPDATE session_plan_activations
         SET "currentStepIndex" = COALESCE($3, "currentStepIndex"),
             "stepStates" = "stepStates" || COALESCE($4::jsonb, '{}'::jsonb),
             status = COALESCE($5, status),
             "completedAt" = CASE
               WHEN $5 = 'completed' THEN COALESCE("completedAt", NOW())
               WHEN $5 = 'active' THEN NULL
               ELSE "completedAt"
             END,
             revision = revision + 1,
             "updatedAt" = NOW()
         WHERE id = $1 AND "campaignId" = $2 AND revision = $6
         RETURNING *`,
        [
          input.activationId,
          input.campaignId,
          input.currentStepIndex,
          input.stepStates ? JSON.stringify(input.stepStates) : null,
          input.status ?? null,
          input.expectedRevision,
        ],
      );
      const updated = result.rows[0];
      if (!updated) {
        throw new SessionPlanActivationError(
          'Session plan progress changed while it was being updated',
          'conflict',
        );
      }
      return updated;
    });
  }

  async advanceSessionPlanActivation(
    input: AdvanceSessionPlanActivationInput,
    client?: PoolClient,
  ): Promise<SessionPlanActivationRecord> {
    return this.withTransaction(client, async (executor) => {
      const activation = await this.lockActivation(
        input.campaignId,
        input.activationId,
        executor,
      );
      if (
        input.expectedRevision !== undefined &&
        activation.revision !== input.expectedRevision
      ) {
        throw new SessionPlanActivationError(
          `Session plan activation ${input.activationId} is at revision ${activation.revision}, not ${input.expectedRevision}`,
          'conflict',
        );
      }
      if (activation.status !== 'active') {
        throw new SessionPlanActivationError(
          'Only an active session plan can advance',
          'inactive',
        );
      }

      const revision = await this.getRevision(
        activation.sessionPlanId,
        activation.planRevision,
        executor,
      );
      if (!revision) {
        throw new SessionPlanActivationError(
          `Session plan revision ${activation.planRevision} does not exist`,
          'invalid-revision',
        );
      }

      const mainSteps = mainTrackSteps(revision.data as SessionPlan);
      const step = mainSteps[input.stepIndex];
      if (
        !step ||
        step.id !== input.stepId ||
        input.stepIndex !== activation.currentStepIndex
      ) {
        throw new SessionPlanActivationError(
          'The requested step is not the active session-plan step',
          'invalid-step',
        );
      }

      const priorState = activation.stepStates?.[input.stepId];
      const stepStates = {
        ...activation.stepStates,
        [input.stepId]: {
          // Keep runtime facts such as a deployed encounterRunId.
          ...(typeof priorState === 'object' && priorState !== null
            ? priorState
            : {}),
          completed: true,
          completedAt: new Date().toISOString(),
          completedBy: input.completedBy,
        },
      };
      const nextStepIndex = Math.min(
        input.stepIndex + 1,
        Math.max(mainSteps.length - 1, 0),
      );
      const updatedResult = await executor.query<SessionPlanActivationRecord>(
        `UPDATE session_plan_activations
           SET "currentStepIndex" = $3,
               "stepStates" = $4::jsonb,
               revision = revision + 1,
               "updatedAt" = NOW()
           WHERE id = $1
             AND "campaignId" = $2
             AND status = 'active'
             AND "currentStepIndex" = $5
             AND revision = $6
           RETURNING *`,
        [
          input.activationId,
          input.campaignId,
          nextStepIndex,
          JSON.stringify(stepStates),
          input.stepIndex,
          activation.revision,
        ],
      );
      const updated = updatedResult.rows[0];
      if (!updated) {
        throw new SessionPlanActivationError(
          'Session plan progress changed while the step was being completed',
          'conflict',
        );
      }
      return updated;
    });
  }

  private async lockActivation(
    campaignId: string,
    activationId: string,
    executor: PoolClient,
  ): Promise<SessionPlanActivationRecord> {
    const result = await executor.query<SessionPlanActivationRecord>(
      `SELECT * FROM session_plan_activations
       WHERE id = $1 AND "campaignId" = $2
       FOR UPDATE`,
      [activationId, campaignId],
    );
    const activation = result.rows[0];
    if (!activation) {
      throw new SessionPlanActivationError(
        `Session plan activation ${activationId} not found in campaign ${campaignId}`,
        'not-found',
      );
    }
    return activation;
  }

  async exportStudio(campaignId: string, owner: string) {
    return this.withTransaction(undefined, async (client) => {
      await client.query(
        'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY',
      );
      const campaign = await client.query(
        'SELECT id,name,description,edition,mode,mood FROM campaigns WHERE id=$1 AND "dmId"=$2',
        [campaignId, owner],
      );
      if (!campaign.rowCount) throw new BackupError('Owner access required.');
      const objects = await client.query(
        'SELECT id,kind,title,status,"currentRevision" FROM campaign_objects WHERE "campaignId"=$1 ORDER BY id',
        [campaignId],
      );
      const revisions = await client.query(
        'SELECT r."objectId",r.revision,r."schemaVersion",r.data,r."dependencyManifest" FROM campaign_object_revisions r JOIN campaign_objects o ON o.id=r."objectId" WHERE o."campaignId"=$1 ORDER BY r."objectId",r.revision',
        [campaignId],
      );
      const pins = await client.query<{ objectId: string }>(
        'SELECT p."objectId" FROM campaign_object_pins p JOIN campaign_objects o ON o.id=p."objectId" WHERE o."campaignId"=$1 AND p."userId"=$2',
        [campaignId, owner],
      );
      return signBackup(
        {
          version: 1,
          copyId: randomUUID(),
          campaign: campaign.rows[0],
          objects: objects.rows,
          revisions: revisions.rows,
          pins: pins.rows.map((p) => p.objectId),
        },
        owner,
      );
    });
  }

  async restoreStudio(input: unknown, owner: string) {
    const snapshot = verifyBackup(input, owner);
    const { campaign, copyId } = snapshot;
    const copy = prepareCopy(snapshot);
    return this.withTransaction(undefined, async (client) => {
      const created = await client.query(
        'INSERT INTO campaigns (id,name,description,"dmId",scenes,edition,mode,mood) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING',
        [
          copyId,
          campaign.name.slice(0, 236) + ' (restored)',
          campaign.description,
          owner,
          '[]',
          campaign.edition,
          campaign.mode,
          campaign.mood,
        ],
      );
      if (!created.rowCount) {
        const existing = await client.query(
          'SELECT id FROM campaigns WHERE id=$1 AND "dmId"=$2',
          [copyId, owner],
        );
        if (!existing.rowCount) throw new BackupError('Copy unavailable.');
        return { id: copyId, reused: true };
      }
      for (const obj of copy.objects) {
        await client.query(
          'INSERT INTO campaign_objects (id,"campaignId",kind,title,status,"currentRevision","createdBy","updatedBy") VALUES ($1,$2,$3,$4,$5,$6,$7,$7)',
          [
            obj.id,
            copyId,
            obj.kind,
            obj.title,
            obj.status,
            obj.currentRevision,
            owner,
          ],
        );
      }
      for (const row of copy.revisions) {
        await this.insertRevision(
          row.objectId,
          {
            ...row,
            dependencies: row.dependencyManifest,
            createdBy: owner,
            requestId: randomUUID(),
          },
          client,
        );
        await this.insertLinks(
          row.objectId,
          row.revision,
          row.dependencyManifest,
          client,
        );
      }
      for (const id of copy.pins)
        await client.query(
          'INSERT INTO campaign_object_pins ("userId","objectId") VALUES ($1,$2)',
          [owner, id],
        );
      return { id: copyId, reused: false };
    });
  }

  async recordStudioOutcome(
    campaignId: string,
    owner: string,
    input: { requestId: string; activationId: string; text: string },
  ) {
    const normalizedText = input.text.trim();
    return this.withTransaction(undefined, async (client) => {
      const activation = await this.lockActivation(
        campaignId,
        input.activationId,
        client,
      );
      const existing = await this.getObject(
        campaignId,
        input.requestId,
        client,
      );
      if (existing) {
        const original = await this.getRevision(existing.id, 1, client);
        const parsed = campaignEntrySchema.safeParse(original?.data);
        const content = parsed.success ? parsed.data.content.value : undefined;
        const envelope =
          content && typeof content === 'object' && 'nexusStudio' in content
            ? content.nexusStudio
            : undefined;
        const fields =
          envelope && typeof envelope === 'object' && 'fields' in envelope
            ? envelope.fields
            : undefined;
        if (
          !fields ||
          typeof fields !== 'object' ||
          !('activationId' in fields) ||
          !('text' in fields) ||
          fields.activationId !== input.activationId ||
          fields.text !== normalizedText ||
          existing.kind !== 'inbox-note' ||
          original?.requestId !== input.requestId ||
          original.createdBy !== owner
        )
          throw new SessionPlanActivationError(
            'Outcome request conflict',
            'conflict',
          );
        return { id: existing.id };
      }
      if (activation.status !== 'active')
        throw new SessionPlanActivationError('Session is no longer active', 'inactive');
      const pinned = await this.getRevision(
        activation.sessionPlanId,
        activation.planRevision,
        client,
      );
      const sessionId =
        sessionPlanSchema.parse(pinned?.data).sessionId ??
        activation.sessionPlanId;
      const now = new Date().toISOString();
      const data = campaignEntrySchema.parse({
        id: input.requestId,
        campaignId,
        revision: 1,
        schemaVersion: 1,
        kind: 'inbox-note',
        visibility: 'dm-only',
        title: normalizedText.slice(0, 80),
        createdAt: now,
        updatedAt: now,
        content: {
          format: 'lexical',
          schemaVersion: 1,
          value: {
            root: { type: 'root', children: [] },
            nexusStudio: {
              v: 1,
              fields: {
                text: normalizedText,
                createdAt: now,
                sessionId,
                activationId: input.activationId,
              },
            },
          },
        },
      });
      await client.query(
        'INSERT INTO campaign_objects (id,"campaignId",kind,title,"createdBy","updatedBy") VALUES ($1,$2,$3,$4,$5,$5)',
        [data.id, campaignId, data.kind, data.title, owner],
      );
      await this.insertRevision(
        data.id,
        {
          revision: 1,
          schemaVersion: 1,
          data,
          dependencies: [],
          createdBy: owner,
          requestId: input.requestId,
        },
        client,
      );
      return { id: data.id };
    });
  }

  /**
   * True when `assetId` is referenced in any revision of a prep object belonging
   * to `campaignId`, authorizing cross-account delivery without exposing unattached assets.
   */
  async isAssetReferencedInCampaign(
    campaignId: string,
    assetId: string,
  ): Promise<boolean> {
    if (!assetId || /[\s"'\\/]/.test(assetId)) return false;
    const escaped = assetId.replace(/[\\%_]/g, '\\$&');
    const result = await this.pool.query(
      `SELECT 1
         FROM campaign_object_revisions r
         JOIN campaign_objects o ON o.id = r."objectId"
        WHERE o."campaignId" = $1
          AND r.data::text LIKE $2 ESCAPE '\\'
        LIMIT 1`,
      [campaignId, `%"${escaped}"%`],
    );
    return (result.rowCount ?? 0) > 0;
  }

  private async insertRevision(
    objectId: string,
    revision: CampaignPrepRevisionInput,
    client: PoolClient,
  ): Promise<CampaignPrepObjectRevisionRecord> {
    const result = await client.query<CampaignPrepObjectRevisionRecord>(
      `INSERT INTO campaign_object_revisions
         ("objectId", revision, "schemaVersion", data, "dependencyManifest", "createdBy", "requestId")
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)
       RETURNING *`,
      [
        objectId,
        revision.revision,
        revision.schemaVersion,
        JSON.stringify(revision.data),
        JSON.stringify(revision.dependencies),
        revision.createdBy,
        revision.requestId,
      ],
    );
    return result.rows[0];
  }

  private async insertLinks(
    objectId: string,
    revision: number,
    dependencies: CampaignObjectRef[],
    client: PoolClient,
  ): Promise<void> {
    const insertedKeys = new Set<string>();

    for (const dependency of dependencies) {
      const targetKey = campaignObjectRefKey(dependency);
      if (insertedKeys.has(targetKey)) {
        continue;
      }
      insertedKeys.add(targetKey);

      await client.query(
        `INSERT INTO campaign_object_links
           ("sourceObjectId", "sourceRevision", "targetKey", target)
         VALUES ($1, $2, $3, $4::jsonb)`,
        [objectId, revision, targetKey, JSON.stringify(dependency)],
      );
    }
  }

  private async withTransaction<T>(
    client: PoolClient | undefined,
    operation: (executor: PoolClient) => Promise<T>,
  ): Promise<T> {
    if (client) {
      return operation(client);
    }

    const transactionClient = await this.pool.connect();
    try {
      await transactionClient.query('BEGIN');
      const result = await operation(transactionClient);
      await transactionClient.query('COMMIT');
      return result;
    } catch (error) {
      await transactionClient.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      transactionClient.release();
    }
  }
}
