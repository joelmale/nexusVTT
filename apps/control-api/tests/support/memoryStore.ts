import { randomUUID } from 'node:crypto';
import { finalizeAudit } from '../../src/audit.js';
import type { Role } from '../../src/permissions.js';
import type {
  AdministratorRecord,
  AdminUser,
  AuditDraft,
  AuditEventInput,
  AuditEventRecord,
  CompleteLoginInput,
  ControlStore,
  CreateLocalUserResult,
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
} from '../../src/store/types.js';
import { redactRowData } from '../../src/store/pgStore.js';

interface RoleRow {
  userId: string;
  role: Role;
  grantedBy: string | null;
  grantedAt: Date;
  revokedAt: Date | null;
  revokedBy: string | null;
}

/**
 * In-memory ControlStore for HTTP tests. The same contract suite
 * (tests/storeContract.ts) runs against this and against PostgreSQL, so the
 * two cannot silently diverge.
 */
export class MemoryControlStore implements ControlStore {
  users = new Map<string, AdminUser>();
  userMeta = new Map<
    string,
    {
      bio: string | null;
      avatarUrl: string | null;
      lastLogin: Date | null;
      createdAt: Date | null;
      updatedAt: Date | null;
      passwordHash?: string;
      passwordSalt?: string;
      passwordIterations?: number;
    }
  >();
  vttSessions = new Map<string, number>();
  impactOverrides = new Map<string, Partial<UserImpactCounts>>();
  identities = new Map<string, string>(); // userId -> subject
  sessions = new Map<string, SessionRecord>();
  roles: RoleRow[] = [];
  audit: AuditEventRecord[] = [];
  failPing = false;
  private nextAuditId = 1;

  addUser(partial: Partial<AdminUser> & { email: string }): AdminUser {
    const user: AdminUser = {
      id: partial.id ?? randomUUID(),
      email: partial.email,
      name: partial.name ?? partial.email.split('@')[0]!,
      displayName: partial.displayName ?? null,
      provider: partial.provider ?? 'google',
      isActive: partial.isActive ?? true,
    };
    this.users.set(user.id, user);
    this.userMeta.set(user.id, {
      bio: null,
      avatarUrl: null,
      lastLogin: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return user;
  }

  addRole(userId: string, role: Role, at = new Date()): void {
    this.roles.push({ userId, role, grantedBy: null, grantedAt: at, revokedAt: null, revokedBy: null });
  }

  async ping(): Promise<void> {
    if (this.failPing) throw new Error('database unavailable');
  }

  async findAdminEligibleUserByEmail(email: string): Promise<AdminUser | null> {
    const matches = [...this.users.values()].filter(
      (user) =>
        (user.provider === 'google' || user.provider === 'local') &&
        user.email.toLowerCase() === email.toLowerCase(),
    );
    return matches.length === 1 ? { ...matches[0]! } : null;
  }

  async getIdentitySubject(userId: string): Promise<string | null> {
    return this.identities.get(userId) ?? null;
  }

  async findUserIdBySubject(subject: string): Promise<string | null> {
    for (const [userId, bound] of this.identities) if (bound === subject) return userId;
    return null;
  }

  async getActiveRoles(userId: string): Promise<Role[]> {
    return this.roles
      .filter((row) => row.userId === userId && row.revokedAt === null)
      .map((row) => row.role)
      .sort();
  }

  async completeLogin(input: CompleteLoginInput): Promise<'ok' | 'subject_conflict'> {
    if (input.bindSubject !== null) {
      const existing = this.identities.get(input.userId);
      const owner = await this.findUserIdBySubject(input.bindSubject);
      if ((existing !== undefined && existing !== input.bindSubject) || (owner !== null && owner !== input.userId)) {
        return 'subject_conflict';
      }
      this.identities.set(input.userId, input.bindSubject);
    }
    if (input.replaceSessionHash) this.sessions.delete(input.replaceSessionHash);
    this.sessions.set(input.session.idHash, { ...input.session });
    this.pushAudit(input.audit);
    return 'ok';
  }

  async getSessionContext(idHash: string): Promise<SessionContext | null> {
    const session = this.sessions.get(idHash);
    if (!session) return null;
    const user = this.users.get(session.userId);
    if (!user) return null;
    return { session: { ...session }, user: { ...user }, roles: await this.getActiveRoles(user.id) };
  }

  async touchSession(idHash: string, at: Date): Promise<void> {
    const session = this.sessions.get(idHash);
    if (session && at > session.lastSeenAt) session.lastSeenAt = at;
  }

  async deleteSession(idHash: string, audit?: AuditEventInput): Promise<void> {
    this.sessions.delete(idHash);
    if (audit) this.pushAudit(audit);
  }

  private deleteSessionsFor(userId: string): void {
    for (const [hash, session] of this.sessions) if (session.userId === userId) this.sessions.delete(hash);
  }

  async grantRole(
    input: { email: string; role: Role; grantedBy: string | null; at: Date },
    audit: AuditDraft,
  ): Promise<GrantResult> {
    const user = await this.findAdminEligibleUserByEmail(input.email);
    if (!user || !user.isActive) {
      this.pushAudit({ ...audit, resourceId: null, outcome: 'failure', summary: { ...audit.summary, result: 'user_not_found' } });
      return { status: 'user_not_found' };
    }
    if ((await this.getActiveRoles(user.id)).includes(input.role)) {
      this.pushAudit({ ...audit, resourceId: user.id, outcome: 'conflict', summary: { ...audit.summary, result: 'already_active' } });
      return { status: 'already_active', userId: user.id };
    }
    this.roles.push({ userId: user.id, role: input.role, grantedBy: input.grantedBy, grantedAt: input.at, revokedAt: null, revokedBy: null });
    this.deleteSessionsFor(user.id);
    this.pushAudit({ ...audit, resourceId: user.id, outcome: 'success', summary: { ...audit.summary, result: 'granted' } });
    return { status: 'granted', userId: user.id };
  }

  async revokeRole(
    input: { userId: string; role: Role; revokedBy: string | null; at: Date },
    audit: AuditDraft,
  ): Promise<RevokeResult> {
    const row = this.roles.find((r) => r.userId === input.userId && r.role === input.role && r.revokedAt === null);
    if (!row) {
      this.pushAudit({ ...audit, resourceId: input.userId, outcome: 'failure', summary: { ...audit.summary, result: 'not_active' } });
      return 'not_active';
    }
    if (input.role === 'platform_admin') {
      const others = this.roles.filter(
        (r) => r.role === 'platform_admin' && r.revokedAt === null && r.userId !== input.userId && this.users.get(r.userId)?.isActive === true,
      );
      if (others.length === 0) {
        this.pushAudit({ ...audit, resourceId: input.userId, outcome: 'conflict', summary: { ...audit.summary, result: 'last_platform_admin' } });
        return 'last_platform_admin';
      }
    }
    row.revokedAt = input.at > row.grantedAt ? input.at : row.grantedAt;
    row.revokedBy = input.revokedBy;
    this.deleteSessionsFor(input.userId);
    this.pushAudit({ ...audit, resourceId: input.userId, outcome: 'success', summary: { ...audit.summary, result: 'revoked' } });
    return 'revoked';
  }

  async listAdministrators(): Promise<AdministratorRecord[]> {
    const byUser = new Map<string, AdministratorRecord>();
    const active = this.roles
      .filter((row) => row.revokedAt === null)
      .sort((a, b) => a.role.localeCompare(b.role));
    for (const row of active) {
      const user = this.users.get(row.userId);
      if (!user) continue;
      let record = byUser.get(user.id);
      if (!record) {
        record = { user: { ...user }, roles: [] };
        byUser.set(user.id, record);
      }
      record.roles.push({ role: row.role, grantedAt: row.grantedAt, grantedBy: row.grantedBy });
    }
      return [...byUser.values()].sort((a, b) => a.user.email.toLowerCase().localeCompare(b.user.email.toLowerCase()));
  }

  private async toManagedSummary(user: AdminUser): Promise<ManagedUserSummary> {
    const meta = this.userMeta.get(user.id);
    return {
      id: user.id,
      email: user.provider === 'guest' && user.email === '' ? null : user.email,
      name: user.name,
      displayName: user.displayName,
      provider: user.provider,
      isActive: user.isActive,
      lastLogin: meta?.lastLogin ?? null,
      createdAt: meta?.createdAt ?? null,
      updatedAt: meta?.updatedAt ?? null,
      roles: await this.getActiveRoles(user.id),
    };
  }

  private countAdminSessions(userId: string): number {
    let count = 0;
    for (const session of this.sessions.values()) {
      if (session.userId === userId) count++;
    }
    return count;
  }

  private deleteAdminSessionsCount(userId: string): number {
    let count = 0;
    for (const [hash, session] of this.sessions) {
      if (session.userId === userId) {
        this.sessions.delete(hash);
        count++;
      }
    }
    return count;
  }

  private revokeVttSessionsCount(userId: string): number {
    const count = this.vttSessions.get(userId) ?? 0;
    this.vttSessions.delete(userId);
    return count;
  }

  private buildImpact(userId: string): UserImpactCounts {
    const override = this.impactOverrides.get(userId);
    return {
      campaignsOwned: override?.campaignsOwned ?? 0,
      charactersOwned: override?.charactersOwned ?? 0,
      hostedSessions: override?.hostedSessions ?? 0,
      activeVttSessions: this.vttSessions.get(userId) ?? override?.activeVttSessions ?? 0,
      activeAdminSessions: this.countAdminSessions(userId),
    };
  }

  async listUsers(options: ListUsersOptions): Promise<ListUsersResult> {
    const search = options.search?.trim().toLowerCase();
    const filtered: ManagedUserSummary[] = [];
    for (const user of this.users.values()) {
      if (options.provider && user.provider !== options.provider) continue;
      if (options.status === 'active' && !user.isActive) continue;
      if (options.status === 'inactive' && user.isActive) continue;
      if (search) {
        const hay = `${user.email} ${user.name} ${user.displayName ?? ''}`.toLowerCase();
        if (!hay.includes(search)) continue;
      }
      filtered.push(await this.toManagedSummary(user));
    }
    filtered.sort((a, b) => {
      const timeDiff = (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);
      if (timeDiff !== 0) return timeDiff;
      return a.id.localeCompare(b.id);
    });
    return {
      users: filtered.slice(options.offset, options.offset + options.limit),
      totalCount: filtered.length,
      limit: options.limit,
      offset: options.offset,
    };
  }

  async getUserDetail(userId: string): Promise<ManagedUserDetail | null> {
    const user = this.users.get(userId);
    if (!user) return null;
    const meta = this.userMeta.get(userId);
    return {
      ...(await this.toManagedSummary(user)),
      bio: meta?.bio ?? null,
      avatarUrl: meta?.avatarUrl ?? null,
      hasAdminIdentity: this.identities.has(userId),
      impact: this.buildImpact(userId),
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
    for (const existing of this.users.values()) {
      if (existing.email && existing.email.toLowerCase() === input.email.toLowerCase()) {
        this.pushAudit({
          ...audit,
          resourceId: null,
          outcome: 'conflict',
          summary: { ...audit.summary, result: 'email_exists' },
        });
        return { status: 'email_exists' };
      }
    }
    const now = new Date();
    const user: AdminUser = {
      id: randomUUID(),
      email: input.email,
      name: input.name,
      displayName: input.displayName,
      provider: 'local',
      isActive: true,
    };
    this.users.set(user.id, user);
    this.userMeta.set(user.id, {
      bio: null,
      avatarUrl: null,
      lastLogin: null,
      createdAt: now,
      updatedAt: now,
      passwordHash: input.passwordHash,
      passwordSalt: input.passwordSalt,
      passwordIterations: input.passwordIterations,
    });
    this.pushAudit({
      ...audit,
      resourceId: user.id,
      outcome: 'success',
      summary: { ...audit.summary, result: 'created' },
    });
    return { status: 'created', user: await this.toManagedSummary(user) };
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
    const user = this.users.get(input.userId);
    if (!user) {
      this.pushAudit({
        ...audit,
        resourceId: input.userId,
        outcome: 'failure',
        summary: { ...audit.summary, result: 'not_found' },
      });
      return { status: 'not_found' };
    }
    const previousActive = user.isActive;
    if (input.isActive === false) {
      if (input.userId === input.actorUserId) {
        this.pushAudit({
          ...audit,
          resourceId: input.userId,
          outcome: 'conflict',
          summary: { ...audit.summary, result: 'self_deactivation_forbidden' },
        });
        return { status: 'self_deactivation_forbidden' };
      }
      const roles = await this.getActiveRoles(user.id);
      if (roles.includes('platform_admin')) {
        const others = this.roles.filter(
          (r) =>
            r.role === 'platform_admin' &&
            r.revokedAt === null &&
            r.userId !== user.id &&
            this.users.get(r.userId)?.isActive === true,
        );
        if (others.length === 0) {
          this.pushAudit({
            ...audit,
            resourceId: input.userId,
            outcome: 'conflict',
            summary: { ...audit.summary, result: 'last_platform_admin' },
          });
          return { status: 'last_platform_admin' };
        }
      }
    }
    if (input.name !== undefined) user.name = input.name;
    if (input.displayName !== undefined) user.displayName = input.displayName;
    if (input.isActive !== undefined) user.isActive = input.isActive;
    const meta = this.userMeta.get(user.id);
    if (meta) meta.updatedAt = new Date();

    let adminSessions = 0;
    let vttSessions = 0;
    if (input.isActive === false) {
      adminSessions = this.deleteAdminSessionsCount(user.id);
      vttSessions = this.revokeVttSessionsCount(user.id);
    }
    this.pushAudit({
      ...audit,
      resourceId: user.id,
      outcome: 'success',
      summary: {
        ...audit.summary,
        previousActive,
        nextActive: user.isActive,
        adminSessions,
        vttSessions,
        result: 'updated',
      },
    });
    return {
      status: 'updated',
      user: await this.toManagedSummary(user),
      revokedSessions: { adminSessions, vttSessions },
    };
  }

  async revokeUserSessions(
    input: { userId: string },
    audit: AuditDraft,
  ): Promise<RevokeUserSessionsResult> {
    if (!this.users.has(input.userId)) {
      this.pushAudit({
        ...audit,
        resourceId: input.userId,
        outcome: 'failure',
        summary: { ...audit.summary, result: 'not_found' },
      });
      return { status: 'not_found' };
    }
    const adminSessions = this.deleteAdminSessionsCount(input.userId);
    const vttSessions = this.revokeVttSessionsCount(input.userId);
    this.pushAudit({
      ...audit,
      resourceId: input.userId,
      outcome: 'success',
      summary: { ...audit.summary, adminSessions, vttSessions, result: 'revoked' },
    });
    return { status: 'revoked', adminSessions, vttSessions };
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
    const user = this.users.get(input.userId);
    if (!user) {
      this.pushAudit({
        ...audit,
        resourceId: input.userId,
        outcome: 'failure',
        summary: { ...audit.summary, result: 'not_found' },
      });
      return { status: 'not_found' };
    }
    if (user.provider !== 'local') {
      this.pushAudit({
        ...audit,
        resourceId: input.userId,
        outcome: 'conflict',
        summary: { ...audit.summary, provider: user.provider, result: 'not_local_user' },
      });
      return { status: 'not_local_user' };
    }
    const meta = this.userMeta.get(user.id);
    if (meta) {
      meta.passwordHash = input.passwordHash;
      meta.passwordSalt = input.passwordSalt;
      meta.passwordIterations = input.passwordIterations;
      meta.updatedAt = new Date();
    }
    const adminSessions = this.deleteAdminSessionsCount(user.id);
    const vttSessions = this.revokeVttSessionsCount(user.id);
    this.pushAudit({
      ...audit,
      resourceId: user.id,
      outcome: 'success',
      summary: { ...audit.summary, adminSessions, vttSessions, result: 'reset' },
    });
    return { status: 'reset', adminSessions, vttSessions };
  }

  async deleteUser(
    input: { userId: string; actorUserId: string },
    audit: AuditDraft,
  ): Promise<DeleteUserResult> {
    if (input.userId === input.actorUserId) {
      this.pushAudit({
        ...audit,
        resourceId: input.userId,
        outcome: 'conflict',
        summary: { ...audit.summary, result: 'self_deletion_forbidden' },
      });
      return { status: 'self_deletion_forbidden' };
    }
    const user = this.users.get(input.userId);
    if (!user) {
      this.pushAudit({
        ...audit,
        resourceId: input.userId,
        outcome: 'failure',
        summary: { ...audit.summary, result: 'not_found' },
      });
      return { status: 'not_found' };
    }
    const roles = await this.getActiveRoles(user.id);
    if (roles.includes('platform_admin')) {
      const others = this.roles.filter(
        (r) =>
          r.role === 'platform_admin' &&
          r.revokedAt === null &&
          r.userId !== user.id &&
          this.users.get(r.userId)?.isActive === true,
      );
      if (others.length === 0) {
        this.pushAudit({
          ...audit,
          resourceId: input.userId,
          outcome: 'conflict',
          summary: { ...audit.summary, result: 'last_platform_admin' },
        });
        return { status: 'last_platform_admin' };
      }
    }
    const impact = this.buildImpact(user.id);
    this.revokeVttSessionsCount(user.id);
    this.deleteAdminSessionsCount(user.id);
    this.roles = this.roles.filter((r) => r.userId !== user.id);
    this.identities.delete(user.id);
    this.users.delete(user.id);
    this.userMeta.delete(user.id);
    this.pushAudit({
      ...audit,
      resourceId: user.id,
      outcome: 'success',
      summary: {
        ...audit.summary,
        targetEmail: user.provider === 'guest' && user.email === '' ? null : user.email,
        provider: user.provider,
        impact,
        result: 'deleted',
      },
    });
    return { status: 'deleted', userId: user.id, impact };
  }

  async listAuditEvents(options: { limit: number; beforeId?: string }): Promise<AuditEventRecord[]> {
    return this.audit
      .filter((event) => options.beforeId === undefined || Number(event.id) < Number(options.beforeId))
      .sort((a, b) => Number(b.id) - Number(a.id))
      .slice(0, options.limit)
      .map((event) => ({ ...event }));
  }

  async appendAudit(event: AuditEventInput): Promise<void> {
    this.pushAudit(event);
  }

  private pushAudit(event: AuditEventInput): void {
    this.audit.push({ ...finalizeAudit(event), id: String(this.nextAuditId++), occurredAt: new Date() });
  }

  async listDatabaseTables(): Promise<DatabaseTableSummary[]> {
    return [
      {
        tableName: 'users',
        schemaName: 'public',
        domain: 'vtt',
        estimatedRows: this.users.size,
        totalBytes: 16384,
        totalSize: '16 kB',
      },
      {
        tableName: 'sessions',
        schemaName: 'public',
        domain: 'vtt',
        estimatedRows: this.sessions.size,
        totalBytes: 8192,
        totalSize: '8 kB',
      },
      {
        tableName: 'admin_audit_events',
        schemaName: 'public',
        domain: 'control',
        estimatedRows: this.audit.length,
        totalBytes: 8192,
        totalSize: '8 kB',
      },
      {
        tableName: 'restricted_table',
        schemaName: 'public',
        domain: 'other',
        estimatedRows: 0,
        totalBytes: 8192,
        totalSize: '8 kB',
      },
    ];
  }

  async getTableSchema(tableName: string): Promise<DatabaseTableSchema | null> {
    if (tableName === 'users') {
      return {
        tableName: 'users',
        columns: [
          { columnName: 'id', ordinalPosition: 1, isNullable: false, dataType: 'uuid', udtName: 'uuid', columnDefault: 'gen_random_uuid()', characterMaximumLength: null, keyType: 'PRIMARY KEY', foreignKeyTarget: null, canSelect: true },
          { columnName: 'email', ordinalPosition: 2, isNullable: false, dataType: 'text', udtName: 'text', columnDefault: null, characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: true },
          { columnName: 'name', ordinalPosition: 3, isNullable: false, dataType: 'text', udtName: 'text', columnDefault: null, characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: true },
          { columnName: 'displayName', ordinalPosition: 4, isNullable: true, dataType: 'text', udtName: 'text', columnDefault: null, characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: true },
          { columnName: 'passwordHash', ordinalPosition: 5, isNullable: true, dataType: 'text', udtName: 'text', columnDefault: null, characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: false },
          { columnName: 'provider', ordinalPosition: 6, isNullable: false, dataType: 'text', udtName: 'text', columnDefault: null, characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: true },
          { columnName: 'isActive', ordinalPosition: 7, isNullable: true, dataType: 'boolean', udtName: 'bool', columnDefault: 'true', characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: true },
        ],
      };
    }
    if (tableName === 'sessions') {
      return {
        tableName: 'sessions',
        columns: [
          { columnName: 'idHash', ordinalPosition: 1, isNullable: false, dataType: 'text', udtName: 'text', columnDefault: null, characterMaximumLength: null, keyType: 'PRIMARY KEY', foreignKeyTarget: null, canSelect: true },
          { columnName: 'userId', ordinalPosition: 2, isNullable: false, dataType: 'uuid', udtName: 'uuid', columnDefault: null, characterMaximumLength: null, keyType: null, foreignKeyTarget: 'users(id)', canSelect: true },
          { columnName: 'csrfToken', ordinalPosition: 3, isNullable: false, dataType: 'text', udtName: 'text', columnDefault: null, characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: true },
          { columnName: 'createdAt', ordinalPosition: 4, isNullable: false, dataType: 'timestamp with time zone', udtName: 'timestamptz', columnDefault: 'now()', characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: true },
        ],
      };
    }
    if (tableName === 'admin_audit_events') {
      return {
        tableName: 'admin_audit_events',
        columns: [
          { columnName: 'id', ordinalPosition: 1, isNullable: false, dataType: 'bigint', udtName: 'int8', columnDefault: null, characterMaximumLength: null, keyType: 'PRIMARY KEY', foreignKeyTarget: null, canSelect: true },
          { columnName: 'occurred_at', ordinalPosition: 2, isNullable: false, dataType: 'timestamp with time zone', udtName: 'timestamptz', columnDefault: 'now()', characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: true },
          { columnName: 'action', ordinalPosition: 3, isNullable: false, dataType: 'text', udtName: 'text', columnDefault: null, characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: true },
          { columnName: 'summary', ordinalPosition: 4, isNullable: false, dataType: 'jsonb', udtName: 'jsonb', columnDefault: null, characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: true },
        ],
      };
    }
    if (tableName === 'restricted_table') {
      return {
        tableName: 'restricted_table',
        columns: [
          { columnName: 'id', ordinalPosition: 1, isNullable: false, dataType: 'uuid', udtName: 'uuid', columnDefault: null, characterMaximumLength: null, keyType: 'PRIMARY KEY', foreignKeyTarget: null, canSelect: false },
          { columnName: 'secret', ordinalPosition: 2, isNullable: false, dataType: 'text', udtName: 'text', columnDefault: null, characterMaximumLength: null, keyType: null, foreignKeyTarget: null, canSelect: false },
        ],
      };
    }
    return null;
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
    if (!schema) return null;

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

    let rawRows: Record<string, unknown>[] = [];
    if (tableName === 'users') {
      rawRows = [...this.users.values()].map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        displayName: u.displayName,
        provider: u.provider,
        isActive: u.isActive,
      }));
    } else if (tableName === 'sessions') {
      rawRows = [...this.sessions.values()].map((s) => ({ ...s }));
    } else if (tableName === 'admin_audit_events') {
      rawRows = this.audit.map((a) => ({ ...a }));
    }

    let sortCol = readableCols[0]!.columnName;
    if (options.sortColumn && readableCols.some((c) => c.columnName === options.sortColumn)) {
      sortCol = options.sortColumn;
    } else {
      const pk = readableCols.find((c) => c.keyType === 'PRIMARY KEY');
      if (pk) sortCol = pk.columnName;
    }
    const desc = options.sortDirection === 'desc';

    rawRows.sort((a, b) => {
      const valA = a[sortCol];
      const valB = b[sortCol];
      if (valA === valB) return 0;
      if (valA === undefined || valA === null) return 1;
      if (valB === undefined || valB === null) return -1;
      const cmp = String(valA).localeCompare(String(valB));
      return desc ? -cmp : cmp;
    });

    const unreadableCols = schema.columns.filter((c) => c.canSelect === false);
    const paged = rawRows.slice(offset, offset + limit).map((r) => {
      const redacted = redactRowData(r);
      for (const col of unreadableCols) {
        redacted[col.columnName] = '[NO ACCESS]';
      }
      return redacted;
    });

    return {
      tableName,
      rows: paged,
      totalCount: rawRows.length,
      limit,
      offset,
      permissionDenied: false,
    };
  }

  async close(): Promise<void> {}
}
