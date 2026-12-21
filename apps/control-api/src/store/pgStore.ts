import pg from 'pg';
import { finalizeAudit } from '../audit.js';
import { isRole, type Role } from '../permissions.js';
import type {
  AdministratorRecord,
  AdminUser,
  AuditDraft,
  AuditEventInput,
  AuditEventRecord,
  CompleteLoginInput,
  ControlStore,
  CreateLocalUserResult,
  DatabaseDomain,
  DatabaseRowsResult,
  DatabaseTableSchema,
  DatabaseTableSummary,
  DeleteUserResult,
  GrantResult,
  ListUsersOptions,
  ListUsersResult,
  ManagedUserDetail,
  ManagedUserSummary,
  ResetLocalUserPasswordResult,
  RevokeResult,
  RevokeUserSessionsResult,
  SessionContext,
  SessionRecord,
  UpdateUserResult,
  UserImpactCounts,
} from './types.js';

type Queryable = Pick<pg.PoolClient, 'query'>;

const VTT_TABLES = new Set([
  'users',
  'campaigns',
  'characters',
  'sessions',
  'room_events',
  'room_entity_versions',
  'players',
  'hosts',
  'chat_messages',
]);

const CODEX_TABLES = new Set([
  'document',
  'documentpage',
  'documentchunk',
  'documententity',
  'structureddata',
  'entitylink',
  'processingjob',
  'documentcollection',
  'syncstatus',
]);

const CONTROL_TABLES = new Set([
  'admin_identities',
  'user_roles',
  'admin_sessions',
  'admin_audit_events',
]);

export function classifyTableDomain(tableName: string): DatabaseDomain {
  const lower = tableName.toLowerCase();
  if (VTT_TABLES.has(lower)) return 'vtt';
  if (CODEX_TABLES.has(lower)) return 'codex';
  if (CONTROL_TABLES.has(lower)) return 'control';
  return 'other';
}

const REDACTED_COLUMNS = new Set([
  'passwordhash',
  'password_hash',
  'passwordsalt',
  'password_salt',
  'idhash',
  'id_hash',
  'csrftoken',
  'csrf_token',
]);

export function redactRowData(row: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (REDACTED_COLUMNS.has(key.toLowerCase())) {
      result[key] = '[REDACTED]';
    } else {
      result[key] = value;
    }
  }
  return result;
}

/** Serializes role changes so the last-platform_admin check cannot race. */
const ROLE_CHANGE_LOCK = "hashtext('nexus_control.user_roles')";

const USER_COLUMNS = `u.id, u.email, u.name, u."displayName", u.provider, u."isActive"`;
const MANAGED_USER_COLUMNS = `u.id, u.email, u.name, u."displayName", u.provider, u."isActive", u."lastLogin", u."createdAt", u."updatedAt"`;
const MANAGED_USER_DETAIL_COLUMNS = `${MANAGED_USER_COLUMNS}, u.bio, u."avatarUrl"`;

interface UserRow {
  id: string;
  email: string;
  name: string;
  displayName: string | null;
  provider: string;
  isActive: boolean | null;
}

interface ManagedUserRow {
  id: string;
  email: string | null;
  name: string;
  displayName: string | null;
  provider: string;
  isActive: boolean | null;
  lastLogin: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
  roles: string[] | null;
}

interface ManagedUserDetailRow extends ManagedUserRow {
  bio: string | null;
  avatarUrl: string | null;
  hasAdminIdentity: boolean;
}

function toManagedUserSummary(row: ManagedUserRow): ManagedUserSummary {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    displayName: row.displayName,
    provider: row.provider,
    isActive: row.isActive === true,
    lastLogin: row.lastLogin ?? null,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
    roles: toRoles(row.roles ?? []),
  };
}

const ZERO_IMPACT: UserImpactCounts = {
  campaignsOwned: 0,
  charactersOwned: 0,
  hostedSessions: 0,
  activeVttSessions: 0,
  activeAdminSessions: 0,
};

function isMissingFunctionError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '42883'
  );
}

function isUniqueViolationError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '23505'
  );
}

function toUser(row: UserRow): AdminUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    displayName: row.displayName,
    provider: row.provider,
    // users."isActive" defaults to TRUE but is nullable; NULL is not active.
    isActive: row.isActive === true,
  };
}

function toRoles(values: unknown[]): Role[] {
  return values.filter(isRole);
}

async function insertAudit(client: Queryable, input: AuditEventInput): Promise<void> {
  const event = finalizeAudit(input);
  await client.query(
    `INSERT INTO admin_audit_events (
       request_id, actor_user_id, actor_email, identity_provider, role_used,
       action, resource_type, resource_id, prior_version, source_ip, outcome, summary
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)`,
    [
      event.requestId,
      event.actorUserId,
      event.actorEmail,
      event.identityProvider,
      event.roleUsed,
      event.action,
      event.resourceType,
      event.resourceId,
      event.priorVersion,
      event.sourceIp,
      event.outcome,
      JSON.stringify(event.summary),
    ],
  );
}

export class PgControlStore implements ControlStore {
  constructor(private readonly pool: pg.Pool) {}

  static fromUrl(connectionString: string): PgControlStore {
    const pool = new pg.Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      application_name: 'nexus-control-api',
    });
    return new PgControlStore(pool);
  }

  private async transaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async findAdminEligibleUserByEmail(email: string): Promise<AdminUser | null> {
    const { rows } = await this.pool.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users u
        WHERE lower(u.email) = lower($1) AND u.provider IN ('google', 'local')
        ORDER BY u.id LIMIT 2`,
      [email],
    );
    // Two eligible rows for one address would make the match ambiguous; refuse.
    return rows.length === 1 && rows[0] ? toUser(rows[0]) : null;
  }

  async getIdentitySubject(userId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ subject: string }>(
      'SELECT subject FROM admin_identities WHERE user_id = $1',
      [userId],
    );
    return rows[0]?.subject ?? null;
  }

  async findUserIdBySubject(subject: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ user_id: string }>(
      'SELECT user_id FROM admin_identities WHERE subject = $1',
      [subject],
    );
    return rows[0]?.user_id ?? null;
  }

  async getActiveRoles(userId: string): Promise<Role[]> {
    return this.activeRoles(this.pool, userId);
  }

  private async activeRoles(client: Queryable, userId: string): Promise<Role[]> {
    const { rows } = await client.query<{ role: string }>(
      'SELECT role FROM user_roles WHERE user_id = $1 AND revoked_at IS NULL ORDER BY role',
      [userId],
    );
    return toRoles(rows.map((row) => row.role));
  }

  async completeLogin(input: CompleteLoginInput): Promise<'ok' | 'subject_conflict'> {
    return this.transaction(async (client) => {
      if (input.bindSubject !== null) {
        const bound = await client.query(
          `INSERT INTO admin_identities (user_id, provider, subject, first_seen_at)
           VALUES ($1, 'google', $2, $3)
           ON CONFLICT DO NOTHING`,
          [input.userId, input.bindSubject, input.session.createdAt],
        );
        if (bound.rowCount !== 1) {
          const { rows } = await client.query<{ user_id: string; subject: string }>(
            'SELECT user_id, subject FROM admin_identities WHERE user_id = $1 OR subject = $2',
            [input.userId, input.bindSubject],
          );
          const consistent = rows.length === 1 && rows[0]?.user_id === input.userId && rows[0]?.subject === input.bindSubject;
          if (!consistent) return 'subject_conflict';
        }
      }
      if (input.replaceSessionHash) {
        await client.query('DELETE FROM admin_sessions WHERE id = $1', [input.replaceSessionHash]);
      }
      const s = input.session;
      await client.query(
        `INSERT INTO admin_sessions
           (id, user_id, csrf_token, created_at, last_seen_at, expires_at, recent_auth_at, source_ip)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [s.idHash, s.userId, s.csrfToken, s.createdAt, s.lastSeenAt, s.expiresAt, s.recentAuthAt, s.sourceIp],
      );
      await insertAudit(client, input.audit);
      return 'ok';
    });
  }

  async getSessionContext(idHash: string): Promise<SessionContext | null> {
    const { rows } = await this.pool.query<
      UserRow & {
        session_id: string;
        csrf_token: string;
        created_at: Date;
        last_seen_at: Date;
        expires_at: Date;
        recent_auth_at: Date;
        source_ip: string | null;
        roles: string[] | null;
      }
    >(
      `SELECT s.id AS session_id, s.csrf_token, s.created_at, s.last_seen_at, s.expires_at,
              s.recent_auth_at, s.source_ip, ${USER_COLUMNS},
              ARRAY(SELECT r.role FROM user_roles r
                     WHERE r.user_id = s.user_id AND r.revoked_at IS NULL
                     ORDER BY r.role) AS roles
         FROM admin_sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.id = $1`,
      [idHash],
    );
    const row = rows[0];
    if (!row) return null;
    const session: SessionRecord = {
      idHash: row.session_id,
      userId: row.id,
      csrfToken: row.csrf_token,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      expiresAt: row.expires_at,
      recentAuthAt: row.recent_auth_at,
      sourceIp: row.source_ip,
    };
    return { session, user: toUser(row), roles: toRoles(row.roles ?? []) };
  }

  async touchSession(idHash: string, at: Date): Promise<void> {
    await this.pool.query(
      'UPDATE admin_sessions SET last_seen_at = GREATEST(last_seen_at, $2) WHERE id = $1',
      [idHash, at],
    );
  }

  async deleteSession(idHash: string, audit?: AuditEventInput): Promise<void> {
    await this.transaction(async (client) => {
      await client.query('DELETE FROM admin_sessions WHERE id = $1', [idHash]);
      if (audit) await insertAudit(client, audit);
    });
  }

  async grantRole(
    input: { email: string; role: Role; grantedBy: string | null; at: Date },
    audit: AuditDraft,
  ): Promise<GrantResult> {
    return this.transaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(${ROLE_CHANGE_LOCK})`);
      const { rows } = await client.query<UserRow>(
        `SELECT ${USER_COLUMNS} FROM users u
          WHERE lower(u.email) = lower($1)
            AND u.provider IN ('google', 'local')
            AND u."isActive" IS TRUE
          ORDER BY u.id LIMIT 2`,
        [input.email],
      );
      if (rows.length !== 1 || !rows[0]) {
        await insertAudit(client, { ...audit, resourceId: null, outcome: 'failure', summary: { ...audit.summary, result: 'user_not_found' } });
        return { status: 'user_not_found' };
      }
      const userId = rows[0].id;
      const inserted = await client.query(
        `INSERT INTO user_roles (user_id, role, granted_by, granted_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, role) WHERE revoked_at IS NULL DO NOTHING`,
        [userId, input.role, input.grantedBy, input.at],
      );
      if (inserted.rowCount !== 1) {
        await insertAudit(client, { ...audit, resourceId: userId, outcome: 'conflict', summary: { ...audit.summary, result: 'already_active' } });
        return { status: 'already_active', userId };
      }
      // Privilege change: force the target to sign in again (session rotation).
      await client.query('DELETE FROM admin_sessions WHERE user_id = $1', [userId]);
      await insertAudit(client, { ...audit, resourceId: userId, outcome: 'success', summary: { ...audit.summary, result: 'granted' } });
      return { status: 'granted', userId };
    });
  }

  async revokeRole(
    input: { userId: string; role: Role; revokedBy: string | null; at: Date },
    audit: AuditDraft,
  ): Promise<RevokeResult> {
    return this.transaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(${ROLE_CHANGE_LOCK})`);
      const active = await client.query<{ id: string }>(
        'SELECT id FROM user_roles WHERE user_id = $1 AND role = $2 AND revoked_at IS NULL',
        [input.userId, input.role],
      );
      if (active.rowCount !== 1) {
        await insertAudit(client, { ...audit, resourceId: input.userId, outcome: 'failure', summary: { ...audit.summary, result: 'not_active' } });
        return 'not_active';
      }
      if (input.role === 'platform_admin') {
        const { rows } = await client.query<{ count: string }>(
          `SELECT count(*) AS count FROM user_roles r
             JOIN users u ON u.id = r.user_id
            WHERE r.role = 'platform_admin' AND r.revoked_at IS NULL
              AND u."isActive" IS TRUE AND r.user_id <> $1`,
          [input.userId],
        );
        if (Number(rows[0]?.count ?? 0) < 1) {
          await insertAudit(client, { ...audit, resourceId: input.userId, outcome: 'conflict', summary: { ...audit.summary, result: 'last_platform_admin' } });
          return 'last_platform_admin';
        }
      }
      await client.query(
        'UPDATE user_roles SET revoked_at = GREATEST($2::timestamptz, granted_at), revoked_by = $3 WHERE id = $1',
        [active.rows[0]?.id, input.at, input.revokedBy],
      );
      await client.query('DELETE FROM admin_sessions WHERE user_id = $1', [input.userId]);
      await insertAudit(client, { ...audit, resourceId: input.userId, outcome: 'success', summary: { ...audit.summary, result: 'revoked' } });
      return 'revoked';
    });
  }

  async listAdministrators(): Promise<AdministratorRecord[]> {
    const { rows } = await this.pool.query<UserRow & { role: string; granted_at: Date; granted_by: string | null }>(
      `SELECT ${USER_COLUMNS}, r.role, r.granted_at, r.granted_by
         FROM user_roles r JOIN users u ON u.id = r.user_id
        WHERE r.revoked_at IS NULL
        ORDER BY lower(u.email), r.role`,
    );
    const byUser = new Map<string, AdministratorRecord>();
    for (const row of rows) {
      if (!isRole(row.role)) continue;
      let record = byUser.get(row.id);
      if (!record) {
        record = { user: toUser(row), roles: [] };
        byUser.set(row.id, record);
      }
      record.roles.push({ role: row.role, grantedAt: row.granted_at, grantedBy: row.granted_by });
    }
    return [...byUser.values()];
  }

  private async getImpactCounts(client: Queryable, userId: string): Promise<UserImpactCounts> {
    try {
      const { rows } = await client.query<{
        campaigns_owned: string;
        characters_owned: string;
        hosted_sessions: string;
        active_vtt_sessions: string;
        active_admin_sessions: string;
      }>('SELECT * FROM control_user_impact_counts($1)', [userId]);
      const row = rows[0];
      if (!row) return { ...ZERO_IMPACT };
      return {
        campaignsOwned: Number(row.campaigns_owned ?? 0),
        charactersOwned: Number(row.characters_owned ?? 0),
        hostedSessions: Number(row.hosted_sessions ?? 0),
        activeVttSessions: Number(row.active_vtt_sessions ?? 0),
        activeAdminSessions: Number(row.active_admin_sessions ?? 0),
      };
    } catch (error) {
      if (isMissingFunctionError(error)) {
        const { rows } = await client.query<{ count: string }>(
          'SELECT count(*)::text AS count FROM admin_sessions WHERE user_id = $1',
          [userId],
        );
        return { ...ZERO_IMPACT, activeAdminSessions: Number(rows[0]?.count ?? 0) };
      }
      throw error;
    }
  }

  private async revokeVttSessions(client: Queryable, userId: string): Promise<number> {
    try {
      const { rows } = await client.query<{ count: string }>(
        'SELECT control_revoke_user_vtt_sessions($1)::text AS count',
        [userId],
      );
      return Number(rows[0]?.count ?? 0);
    } catch (error) {
      if (isMissingFunctionError(error)) return 0;
      throw error;
    }
  }

  async listUsers(options: ListUsersOptions): Promise<ListUsersResult> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (options.search && options.search.trim().length > 0) {
      params.push(`%${options.search.trim()}%`);
      const idx = params.length;
      conditions.push(
        `(COALESCE(u.email, '') ILIKE $${idx} OR u.name ILIKE $${idx} OR COALESCE(u."displayName", '') ILIKE $${idx})`,
      );
    }
    if (options.provider) {
      params.push(options.provider);
      conditions.push(`u.provider = $${params.length}`);
    }
    if (options.status === 'active') {
      conditions.push('u."isActive" IS TRUE');
    } else if (options.status === 'inactive') {
      conditions.push('u."isActive" IS NOT TRUE');
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await this.pool.query<{ count: string }>(
      `SELECT count(*)::bigint AS count FROM users u ${whereClause}`,
      params,
    );
    const totalCount = Number(countRes.rows[0]?.count ?? 0);

    const limitParam = params.length + 1;
    const offsetParam = params.length + 2;
    const { rows } = await this.pool.query<ManagedUserRow>(
      `SELECT ${MANAGED_USER_COLUMNS},
              ARRAY(SELECT r.role FROM user_roles r
                     WHERE r.user_id = u.id AND r.revoked_at IS NULL
                     ORDER BY r.role) AS roles
         FROM users u
         ${whereClause}
        ORDER BY u."createdAt" DESC NULLS LAST, u.id ASC
        LIMIT $${limitParam} OFFSET $${offsetParam}`,
      [...params, options.limit, options.offset],
    );
    return {
      users: rows.map(toManagedUserSummary),
      totalCount,
      limit: options.limit,
      offset: options.offset,
    };
  }

  async getUserDetail(userId: string): Promise<ManagedUserDetail | null> {
    const { rows } = await this.pool.query<ManagedUserDetailRow>(
      `SELECT ${MANAGED_USER_DETAIL_COLUMNS},
              ARRAY(SELECT r.role FROM user_roles r
                     WHERE r.user_id = u.id AND r.revoked_at IS NULL
                     ORDER BY r.role) AS roles,
              EXISTS(SELECT 1 FROM admin_identities ai WHERE ai.user_id = u.id) AS "hasAdminIdentity"
         FROM users u
        WHERE u.id = $1`,
      [userId],
    );
    const row = rows[0];
    if (!row) return null;
    const impact = await this.getImpactCounts(this.pool, userId);
    return {
      ...toManagedUserSummary(row),
      bio: row.bio ?? null,
      avatarUrl: row.avatarUrl ?? null,
      hasAdminIdentity: row.hasAdminIdentity === true,
      impact,
    };
  }

  async createLocalUser(
    input: {
      email: string;
      name: string;
      displayName: string | null;
      passwordHash: string;
      passwordSalt: string;
      passwordIterations: number;
    },
    audit: AuditDraft,
  ): Promise<CreateLocalUserResult> {
    return this.transaction(async (client) => {
      const existing = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE lower(email) = lower($1) LIMIT 1',
        [input.email],
      );
      if (existing.rows.length > 0) {
        await insertAudit(client, {
          ...audit,
          resourceId: null,
          outcome: 'conflict',
          summary: { ...audit.summary, result: 'email_exists' },
        });
        return { status: 'email_exists' };
      }
      try {
        const { rows } = await client.query<ManagedUserRow>(
          `INSERT INTO users (email, name, "displayName", provider, "passwordHash", "passwordSalt", "passwordIterations", "isActive")
           VALUES ($1, $2, $3, 'local', $4, $5, $6, TRUE)
           RETURNING id, email, name, "displayName", provider, "isActive", "lastLogin", "createdAt", "updatedAt", ARRAY[]::text[] AS roles`,
          [
            input.email,
            input.name,
            input.displayName,
            input.passwordHash,
            input.passwordSalt,
            input.passwordIterations,
          ],
        );
        const created = toManagedUserSummary(rows[0]!);
        await insertAudit(client, {
          ...audit,
          resourceId: created.id,
          outcome: 'success',
          summary: { ...audit.summary, result: 'created' },
        });
        return { status: 'created', user: created };
      } catch (error) {
        if (isUniqueViolationError(error)) {
          await insertAudit(client, {
            ...audit,
            resourceId: null,
            outcome: 'conflict',
            summary: { ...audit.summary, result: 'email_exists' },
          });
          return { status: 'email_exists' };
        }
        throw error;
      }
    });
  }

  async updateUser(
    input: {
      userId: string;
      actorUserId: string;
      name?: string;
      displayName?: string | null;
      isActive?: boolean;
    },
    audit: AuditDraft,
  ): Promise<UpdateUserResult> {
    return this.transaction(async (client) => {
      if (input.isActive === false) {
        await client.query(`SELECT pg_advisory_xact_lock(${ROLE_CHANGE_LOCK})`);
      }
      const currentRes = await client.query<ManagedUserRow>(
        `SELECT ${MANAGED_USER_COLUMNS},
                ARRAY(SELECT r.role FROM user_roles r
                       WHERE r.user_id = u.id AND r.revoked_at IS NULL
                       ORDER BY r.role) AS roles
           FROM users u
          WHERE u.id = $1`,
        [input.userId],
      );
      const current = currentRes.rows[0];
      if (!current) {
        await insertAudit(client, {
          ...audit,
          resourceId: input.userId,
          outcome: 'failure',
          summary: { ...audit.summary, result: 'not_found' },
        });
        return { status: 'not_found' };
      }
      const currentRoles = toRoles(current.roles ?? []);
      if (input.isActive === false) {
        if (input.userId === input.actorUserId) {
          await insertAudit(client, {
            ...audit,
            resourceId: input.userId,
            outcome: 'conflict',
            summary: { ...audit.summary, result: 'self_deactivation_forbidden' },
          });
          return { status: 'self_deactivation_forbidden' };
        }
        if (currentRoles.includes('platform_admin')) {
          const { rows } = await client.query<{ count: string }>(
            `SELECT count(*) AS count FROM user_roles r
               JOIN users u ON u.id = r.user_id
              WHERE r.role = 'platform_admin' AND r.revoked_at IS NULL
                AND u."isActive" IS TRUE AND r.user_id <> $1`,
            [input.userId],
          );
          if (Number(rows[0]?.count ?? 0) < 1) {
            await insertAudit(client, {
              ...audit,
              resourceId: input.userId,
              outcome: 'conflict',
              summary: { ...audit.summary, result: 'last_platform_admin' },
            });
            return { status: 'last_platform_admin' };
          }
        }
      }

      const sets: string[] = [];
      const values: unknown[] = [input.userId];
      if (input.name !== undefined) {
        values.push(input.name);
        sets.push(`name = $${values.length}`);
      }
      if (input.displayName !== undefined) {
        values.push(input.displayName);
        sets.push(`"displayName" = $${values.length}`);
      }
      if (input.isActive !== undefined) {
        values.push(input.isActive);
        sets.push(`"isActive" = $${values.length}`);
      }
      sets.push('"updatedAt" = NOW()');

      const updatedRes = await client.query<ManagedUserRow>(
        `UPDATE users u
            SET ${sets.join(', ')}
          WHERE u.id = $1
          RETURNING ${MANAGED_USER_COLUMNS},
                    ARRAY(SELECT r.role FROM user_roles r
                           WHERE r.user_id = u.id AND r.revoked_at IS NULL
                           ORDER BY r.role) AS roles`,
        values,
      );
      const updated = toManagedUserSummary(updatedRes.rows[0]!);
      let adminSessions = 0;
      let vttSessions = 0;
      if (input.isActive === false) {
        const deletedAdmin = await client.query(
          'DELETE FROM admin_sessions WHERE user_id = $1',
          [input.userId],
        );
        adminSessions = deletedAdmin.rowCount ?? 0;
        vttSessions = await this.revokeVttSessions(client, input.userId);
      }
      await insertAudit(client, {
        ...audit,
        resourceId: input.userId,
        outcome: 'success',
        summary: {
          ...audit.summary,
          previousActive: current.isActive === true,
          nextActive: updated.isActive,
          adminSessions,
          vttSessions,
          result: 'updated',
        },
      });
      return { status: 'updated', user: updated, revokedSessions: { adminSessions, vttSessions } };
    });
  }

  async revokeUserSessions(
    input: { userId: string },
    audit: AuditDraft,
  ): Promise<RevokeUserSessionsResult> {
    return this.transaction(async (client) => {
      const exists = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE id = $1',
        [input.userId],
      );
      if (exists.rows.length === 0) {
        await insertAudit(client, {
          ...audit,
          resourceId: input.userId,
          outcome: 'failure',
          summary: { ...audit.summary, result: 'not_found' },
        });
        return { status: 'not_found' };
      }
      const deletedAdmin = await client.query(
        'DELETE FROM admin_sessions WHERE user_id = $1',
        [input.userId],
      );
      const adminSessions = deletedAdmin.rowCount ?? 0;
      const vttSessions = await this.revokeVttSessions(client, input.userId);
      await insertAudit(client, {
        ...audit,
        resourceId: input.userId,
        outcome: 'success',
        summary: { ...audit.summary, adminSessions, vttSessions, result: 'revoked' },
      });
      return { status: 'revoked', adminSessions, vttSessions };
    });
  }

  async resetLocalUserPassword(
    input: {
      userId: string;
      passwordHash: string;
      passwordSalt: string;
      passwordIterations: number;
    },
    audit: AuditDraft,
  ): Promise<ResetLocalUserPasswordResult> {
    return this.transaction(async (client) => {
      const existing = await client.query<{ id: string; provider: string }>(
        'SELECT id, provider FROM users WHERE id = $1',
        [input.userId],
      );
      const row = existing.rows[0];
      if (!row) {
        await insertAudit(client, {
          ...audit,
          resourceId: input.userId,
          outcome: 'failure',
          summary: { ...audit.summary, result: 'not_found' },
        });
        return { status: 'not_found' };
      }
      if (row.provider !== 'local') {
        await insertAudit(client, {
          ...audit,
          resourceId: input.userId,
          outcome: 'conflict',
          summary: { ...audit.summary, provider: row.provider, result: 'not_local_user' },
        });
        return { status: 'not_local_user' };
      }
      await client.query(
        `UPDATE users
            SET "passwordHash" = $2,
                "passwordSalt" = $3,
                "passwordIterations" = $4,
                "updatedAt" = NOW()
          WHERE id = $1`,
        [input.userId, input.passwordHash, input.passwordSalt, input.passwordIterations],
      );
      const deletedAdmin = await client.query(
        'DELETE FROM admin_sessions WHERE user_id = $1',
        [input.userId],
      );
      const adminSessions = deletedAdmin.rowCount ?? 0;
      const vttSessions = await this.revokeVttSessions(client, input.userId);
      await insertAudit(client, {
        ...audit,
        resourceId: input.userId,
        outcome: 'success',
        summary: { ...audit.summary, adminSessions, vttSessions, result: 'reset' },
      });
      return { status: 'reset', adminSessions, vttSessions };
    });
  }

  async deleteUser(
    input: { userId: string; actorUserId: string },
    audit: AuditDraft,
  ): Promise<DeleteUserResult> {
    return this.transaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(${ROLE_CHANGE_LOCK})`);
      if (input.userId === input.actorUserId) {
        await insertAudit(client, {
          ...audit,
          resourceId: input.userId,
          outcome: 'conflict',
          summary: { ...audit.summary, result: 'self_deletion_forbidden' },
        });
        return { status: 'self_deletion_forbidden' };
      }
      const currentRes = await client.query<{
        id: string;
        email: string | null;
        provider: string;
        roles: string[] | null;
      }>(
        `SELECT u.id, u.email, u.provider,
                ARRAY(SELECT r.role FROM user_roles r
                       WHERE r.user_id = u.id AND r.revoked_at IS NULL
                       ORDER BY r.role) AS roles
           FROM users u
          WHERE u.id = $1`,
        [input.userId],
      );
      const current = currentRes.rows[0];
      if (!current) {
        await insertAudit(client, {
          ...audit,
          resourceId: input.userId,
          outcome: 'failure',
          summary: { ...audit.summary, result: 'not_found' },
        });
        return { status: 'not_found' };
      }
      if (toRoles(current.roles ?? []).includes('platform_admin')) {
        const { rows } = await client.query<{ count: string }>(
          `SELECT count(*) AS count FROM user_roles r
             JOIN users u ON u.id = r.user_id
            WHERE r.role = 'platform_admin' AND r.revoked_at IS NULL
              AND u."isActive" IS TRUE AND r.user_id <> $1`,
          [input.userId],
        );
        if (Number(rows[0]?.count ?? 0) < 1) {
          await insertAudit(client, {
            ...audit,
            resourceId: input.userId,
            outcome: 'conflict',
            summary: { ...audit.summary, result: 'last_platform_admin' },
          });
          return { status: 'last_platform_admin' };
        }
      }
      const impact = await this.getImpactCounts(client, input.userId);
      await this.revokeVttSessions(client, input.userId);
      await client.query('DELETE FROM users WHERE id = $1', [input.userId]);
      await insertAudit(client, {
        ...audit,
        resourceId: input.userId,
        outcome: 'success',
        summary: {
          ...audit.summary,
          targetEmail: current.email,
          provider: current.provider,
          impact,
          result: 'deleted',
        },
      });
      return { status: 'deleted', userId: input.userId, impact };
    });
  }

  async listAuditEvents(options: { limit: number; beforeId?: string }): Promise<AuditEventRecord[]> {
    const params: unknown[] = [options.limit];
    let where = '';
    if (options.beforeId) {
      params.push(options.beforeId);
      where = 'WHERE id < $2::bigint';
    }
    const { rows } = await this.pool.query<{
      id: string;
      occurred_at: Date;
      request_id: string | null;
      actor_user_id: string | null;
      actor_email: string | null;
      identity_provider: string | null;
      role_used: string | null;
      action: string;
      resource_type: string | null;
      resource_id: string | null;
      prior_version: string | null;
      source_ip: string | null;
      outcome: AuditEventRecord['outcome'];
      summary: Record<string, unknown>;
    }>(
      `SELECT id::text AS id, occurred_at, request_id, actor_user_id, actor_email, identity_provider,
              role_used, action, resource_type, resource_id, prior_version, source_ip, outcome, summary
         FROM admin_audit_events ${where}
        ORDER BY id DESC
        LIMIT $1`,
      params,
    );
    return rows.map((row) => ({
      id: row.id,
      occurredAt: row.occurred_at,
      requestId: row.request_id,
      actorUserId: row.actor_user_id,
      actorEmail: row.actor_email,
      identityProvider: row.identity_provider,
      roleUsed: isRole(row.role_used) ? row.role_used : null,
      action: row.action,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      priorVersion: row.prior_version,
      sourceIp: row.source_ip,
      outcome: row.outcome,
      summary: row.summary,
    }));
  }

  async appendAudit(event: AuditEventInput): Promise<void> {
    await insertAudit(this.pool, event);
  }

  async listDatabaseTables(): Promise<DatabaseTableSummary[]> {
    const { rows } = await this.pool.query<{
      table_name: string;
      table_schema: string;
      estimated_rows: string;
      total_bytes: string;
      total_size: string;
    }>(
      `SELECT
         t.table_name,
         t.table_schema,
         COALESCE(c.reltuples, 0)::bigint AS estimated_rows,
         COALESCE(pg_total_relation_size(quote_ident(t.table_schema) || '.' || quote_ident(t.table_name)), 0)::bigint AS total_bytes,
         pg_size_pretty(COALESCE(pg_total_relation_size(quote_ident(t.table_schema) || '.' || quote_ident(t.table_name)), 0)) AS total_size
       FROM information_schema.tables t
       LEFT JOIN pg_class c
         ON c.relname = t.table_name
        AND c.relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = t.table_schema)
       WHERE t.table_schema = 'public'
         AND t.table_type = 'BASE TABLE'
       ORDER BY t.table_name ASC`,
    );

    return rows.map((r) => ({
      tableName: r.table_name,
      schemaName: r.table_schema,
      domain: classifyTableDomain(r.table_name),
      estimatedRows: Math.max(0, Math.floor(Number(r.estimated_rows))),
      totalBytes: Number(r.total_bytes),
      totalSize: r.total_size,
    }));
  }

  async getTableSchema(tableName: string): Promise<DatabaseTableSchema | null> {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tableName)) {
      return null;
    }

    const tableCheck = await this.pool.query(
      `SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name = $1`,
      [tableName],
    );
    if (tableCheck.rowCount === 0) {
      return null;
    }

    const { rows } = await this.pool.query<{
      column_name: string;
      ordinal_position: number;
      is_nullable: string;
      data_type: string;
      udt_name: string;
      column_default: string | null;
      character_maximum_length: number | null;
      key_type: 'PRIMARY KEY' | 'UNIQUE' | null;
      foreign_key_target: string | null;
      can_select: boolean;
    }>(
      `SELECT
         c.column_name,
         c.ordinal_position,
         c.is_nullable,
         c.data_type,
         c.udt_name,
         c.column_default,
         c.character_maximum_length,
         pk_info.constraint_type AS key_type,
         fk_info.foreign_key_target,
         has_column_privilege(format('%I.%I', c.table_schema, c.table_name), c.column_name, 'SELECT') AS can_select
       FROM information_schema.columns c
       LEFT JOIN (
         SELECT kcu.column_name, tc.constraint_type
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
          AND tc.table_name = kcu.table_name
         WHERE tc.table_schema = 'public'
           AND tc.table_name = $1
           AND tc.constraint_type IN ('PRIMARY KEY', 'UNIQUE')
       ) pk_info ON c.column_name = pk_info.column_name
       LEFT JOIN (
         SELECT
           kcu.column_name,
           ccu.table_name || '(' || ccu.column_name || ')' AS foreign_key_target
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
          JOIN information_schema.constraint_column_usage ccu
            ON ccu.constraint_name = tc.constraint_name
           AND ccu.table_schema = tc.table_schema
         WHERE tc.table_schema = 'public'
           AND tc.table_name = $1
           AND tc.constraint_type = 'FOREIGN KEY'
       ) fk_info ON c.column_name = fk_info.column_name
       WHERE c.table_schema = 'public' AND c.table_name = $1
       ORDER BY c.ordinal_position ASC`,
      [tableName],
    );

    return {
      tableName,
      columns: rows.map((r) => ({
        columnName: r.column_name,
        ordinalPosition: Number(r.ordinal_position),
        isNullable: r.is_nullable === 'YES',
        dataType: r.data_type,
        udtName: r.udt_name,
        columnDefault: r.column_default,
        characterMaximumLength: r.character_maximum_length ? Number(r.character_maximum_length) : null,
        keyType: r.key_type,
        foreignKeyTarget: r.foreign_key_target,
        canSelect: r.can_select,
      })),
    };
  }

  async getTableRows(
    tableName: string,
    options: {
      limit: number;
      offset: number;
      sortColumn?: string;
      sortDirection?: 'asc' | 'desc';
    },
  ): Promise<DatabaseRowsResult | null> {
    const schema = await this.getTableSchema(tableName);
    if (!schema) {
      return null;
    }

    const limit = Math.min(Math.max(Number(options.limit) || 25, 1), 100);
    const offset = Math.max(Number(options.offset) || 0, 0);

    const readableCols = schema.columns.filter((c) => c.canSelect !== false);
    if (readableCols.length === 0) {
      return {
        tableName,
        rows: [],
        totalCount: 0,
        limit,
        offset,
        permissionDenied: true,
      };
    }

    let sortCol: string;
    if (options.sortColumn && readableCols.some((c) => c.columnName === options.sortColumn)) {
      sortCol = options.sortColumn;
    } else {
      const pk = readableCols.find((c) => c.keyType === 'PRIMARY KEY');
      sortCol = pk ? pk.columnName : readableCols[0]!.columnName;
    }

    const sortDir = options.sortDirection === 'desc' ? 'DESC' : 'ASC';

    const safeTable = `"${tableName.replace(/"/g, '""')}"`;
    const safeSortCol = `"${sortCol.replace(/"/g, '""')}"`;
    const safeSelectCols = readableCols.map((c) => `"${c.columnName.replace(/"/g, '""')}"`).join(', ');
    const countCol = `"${readableCols[0]!.columnName.replace(/"/g, '""')}"`;

    try {
      const countRes = await this.pool.query<{ count: string }>(
        `SELECT count(${countCol})::bigint AS count FROM public.${safeTable}`,
      );
      const totalCount = Number(countRes.rows[0]?.count ?? 0);

      const rowsRes = await this.pool.query<Record<string, unknown>>(
        `SELECT ${safeSelectCols} FROM public.${safeTable} ORDER BY ${safeSortCol} ${sortDir} LIMIT $1 OFFSET $2`,
        [limit, offset],
      );

      const unreadableCols = schema.columns.filter((c) => c.canSelect === false);

      return {
        tableName,
        rows: rowsRes.rows.map((row) => {
          const redacted = redactRowData(row);
          for (const col of unreadableCols) {
            redacted[col.columnName] = '[NO ACCESS]';
          }
          return redacted;
        }),
        totalCount,
        limit,
        offset,
        permissionDenied: false,
      };
    } catch (err: unknown) {
      const pgErr = err as { code?: string; message?: string };
      if (pgErr.code === '42501' || /permission denied/i.test(pgErr.message ?? '')) {
        return {
          tableName,
          rows: [],
          totalCount: 0,
          limit,
          offset,
          permissionDenied: true,
        };
      }
      throw err;
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
