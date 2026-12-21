import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RECENT_AUTH_MS } from '../src/deps.js';
import { generateTemporaryPassword, hashLocalPassword } from '../src/password.js';
import { startHarness, type Harness } from './support/harness.js';

const json = (value: unknown): RequestInit => ({
  body: JSON.stringify(value),
  headers: { 'content-type': 'application/json' },
});

describe('users management routes', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });
  beforeEach(() => {
    h.store.audit.length = 0;
    h.store.roles.length = 0;
    h.store.sessions.clear();
    h.store.users.clear();
    h.store.userMeta.clear();
    h.store.vttSessions.clear();
    h.store.impactOverrides.clear();
    h.store.identities.clear();
  });

  it('lists, searches, filters, and paginates users', async () => {
    const admin = await h.sessionFor(['platform_admin'], { email: 'admin@example.com' });
    const googleActive = h.store.addUser({ email: 'alice@example.com', name: 'Alice', displayName: 'Alice DM', provider: 'google', isActive: true });
    h.store.addRole(googleActive.id, 'operator');
    h.store.addUser({ email: 'bob@example.com', name: 'Bob', provider: 'local', isActive: false });
    h.store.addUser({ email: 'carol@example.com', name: 'Carol', provider: 'discord', isActive: true });

    const allRes = await h.request('/control-api/v1/users?limit=2&offset=0', { session: admin });
    expect(allRes.status).toBe(200);
    const allBody = (await allRes.json()) as { users: Array<{ email: string }>; totalCount: number; limit: number; offset: number };
    expect(allBody.totalCount).toBe(4);
    expect(allBody.users).toHaveLength(2);
    expect(allBody.limit).toBe(2);

    const searchRes = await h.request('/control-api/v1/users?search=alice', { session: admin });
    const searchBody = (await searchRes.json()) as { users: Array<{ email: string; roles: string[] }> };
    expect(searchBody.users).toHaveLength(1);
    expect(searchBody.users[0]?.roles).toEqual(['operator']);

    const providerRes = await h.request('/control-api/v1/users?provider=local&status=inactive', { session: admin });
    const providerBody = (await providerRes.json()) as { users: Array<{ email: string }> };
    expect(providerBody.users.map((u) => u.email)).toEqual(['bob@example.com']);

    expect((await h.request('/control-api/v1/users?provider=invalid', { session: admin })).status).toBe(400);
  });

  it('returns user detail with impact counts and handles invalid/missing IDs', async () => {
    const auditor = await h.sessionFor(['auditor']);
    const target = h.store.addUser({ email: 'dm@example.com', name: 'Dungeon Master' });
    h.store.impactOverrides.set(target.id, { campaignsOwned: 3, charactersOwned: 5, hostedSessions: 2 });
    h.store.vttSessions.set(target.id, 4);
    h.store.identities.set(target.id, 'google-sub-123');

    const res = await h.request(`/control-api/v1/users/${target.id}`, { session: auditor });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: { hasAdminIdentity: boolean }; impact: Record<string, number> };
    expect(body.user.hasAdminIdentity).toBe(true);
    expect(body.impact).toMatchObject({
      campaignsOwned: 3,
      charactersOwned: 5,
      hostedSessions: 2,
      activeVttSessions: 4,
      activeAdminSessions: 0,
    });

    expect((await h.request('/control-api/v1/users/not-a-uuid', { session: auditor })).status).toBe(400);
    expect((await h.request('/control-api/v1/users/00000000-0000-4000-8000-000000000099', { session: auditor })).status).toBe(404);
  });

  it('creates a local user with generated or explicit password and refuses duplicate email', async () => {
    const admin = await h.sessionFor(['platform_admin']);

    const genRes = await h.request('/control-api/v1/users', {
      method: 'POST',
      session: admin,
      ...json({ email: 'LocalOne@Example.com', name: 'Local One' }),
    });
    expect(genRes.status).toBe(201);
    const genBody = (await genRes.json()) as { user: { id: string; email: string; provider: string }; generatedPassword?: string };
    expect(genBody.user.email).toBe('localone@example.com');
    expect(genBody.user.provider).toBe('local');
    expect(genBody.generatedPassword).toBeTruthy();
    expect(JSON.stringify(h.store.audit)).not.toContain(genBody.generatedPassword!);

    const dupRes = await h.request('/control-api/v1/users', {
      method: 'POST',
      session: admin,
      ...json({ email: 'localone@example.com', name: 'Dup' }),
    });
    expect(dupRes.status).toBe(409);
    expect(await dupRes.json()).toMatchObject({ error: 'email_exists' });

    const expRes = await h.request('/control-api/v1/users', {
      method: 'POST',
      session: admin,
      ...json({ email: 'localtwo@example.com', name: 'Local Two', displayName: 'L2', password: 'StrongPassword!123' }),
    });
    expect(expRes.status).toBe(201);
    const expBody = (await expRes.json()) as { generatedPassword?: string };
    expect(expBody.generatedPassword).toBeUndefined();
    expect(JSON.stringify(h.store.audit)).not.toContain('StrongPassword!123');

    const badRes = await h.request('/control-api/v1/users', {
      method: 'POST',
      session: admin,
      ...json({ email: 'bad', name: '' }),
    });
    expect(badRes.status).toBe(400);
    const notJson = await h.request('/control-api/v1/users', {
      method: 'POST',
      session: admin,
      body: 'email=a',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(notJson.status).toBe(415);
  });

  it('updates profile, suspends/reactivates with self and last-admin protection, and revokes sessions', async () => {
    const admin = await h.sessionFor(['platform_admin']);
    const other = await h.sessionFor(['auditor'], { email: 'other@example.com' });
    h.store.vttSessions.set(other.user.id, 3);

    const selfRes = await h.request(`/control-api/v1/users/${admin.user.id}`, {
      method: 'PATCH',
      session: admin,
      ...json({ isActive: false }),
    });
    expect(selfRes.status).toBe(409);
    expect(await selfRes.json()).toMatchObject({ error: 'self_deactivation_forbidden' });

    const secondAdmin = await h.sessionFor(['platform_admin'], { email: 'second@example.com' });
    const suspendOther = await h.request(`/control-api/v1/users/${other.user.id}`, {
      method: 'PATCH',
      session: admin,
      ...json({ displayName: 'Suspended Other', isActive: false }),
    });
    expect(suspendOther.status).toBe(200);
    const suspendBody = (await suspendOther.json()) as { user: { isActive: boolean; displayName: string }; revokedSessions: { adminSessions: number; vttSessions: number } };
    expect(suspendBody.user.isActive).toBe(false);
    expect(suspendBody.user.displayName).toBe('Suspended Other');
    expect(suspendBody.revokedSessions).toEqual({ adminSessions: 1, vttSessions: 3 });
    expect(h.store.sessions.has(other.idHash)).toBe(false);

    const reactivate = await h.request(`/control-api/v1/users/${other.user.id}`, {
      method: 'PATCH',
      session: admin,
      ...json({ isActive: true }),
    });
    expect(reactivate.status).toBe(200);

    // Revoke second admin's role so admin is last; trying to suspend secondAdmin after restoring role works;
    // test last_platform_admin directly via store when another actor tries
    expect(
      await h.store.updateUser(
        { userId: secondAdmin.user.id, actorUserId: admin.user.id, isActive: false },
        {
          requestId: null, actorUserId: admin.user.id, actorEmail: admin.user.email,
          identityProvider: 'google', roleUsed: 'platform_admin', action: 'users.update',
          resourceType: 'user', priorVersion: null, sourceIp: null, summary: {},
        },
      ),
    ).toMatchObject({ status: 'updated' });
    expect(
      await h.store.updateUser(
        { userId: admin.user.id, actorUserId: secondAdmin.user.id, isActive: false },
        {
          requestId: null, actorUserId: secondAdmin.user.id, actorEmail: secondAdmin.user.email,
          identityProvider: 'google', roleUsed: 'platform_admin', action: 'users.update',
          resourceType: 'user', priorVersion: null, sourceIp: null, summary: {},
        },
      ),
    ).toEqual({ status: 'last_platform_admin' });

    const emptyPatch = await h.request(`/control-api/v1/users/${other.user.id}`, {
      method: 'PATCH',
      session: admin,
      ...json({}),
    });
    expect(emptyPatch.status).toBe(400);
  });

  it('force signs out a user from VTT and admin sessions', async () => {
    const admin = await h.sessionFor(['platform_admin']);
    const target = await h.sessionFor(['operator'], { email: 'ops@example.com' });
    h.store.vttSessions.set(target.user.id, 2);

    const res = await h.request(`/control-api/v1/users/${target.user.id}/revoke-sessions`, {
      method: 'POST',
      session: admin,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ userId: target.user.id, adminSessions: 1, vttSessions: 2 });
    expect(h.store.sessions.has(target.idHash)).toBe(false);

    const missing = await h.request('/control-api/v1/users/00000000-0000-4000-8000-000000000099/revoke-sessions', {
      method: 'POST',
      session: admin,
    });
    expect(missing.status).toBe(404);
  });

  it('resets password for local users only and never logs passwords', async () => {
    const admin = await h.sessionFor(['platform_admin']);
    const localUser = h.store.addUser({ email: 'local@example.com', provider: 'local' });
    const local = await h.sessionFor(['auditor'], { user: localUser });
    const google = h.store.addUser({ email: 'google@example.com', provider: 'google' });
    h.store.vttSessions.set(local.user.id, 1);

    const nonLocal = await h.request(`/control-api/v1/users/${google.id}/reset-password`, {
      method: 'POST',
      session: admin,
      ...json({}),
    });
    expect(nonLocal.status).toBe(409);
    expect(await nonLocal.json()).toMatchObject({ error: 'not_local_user' });

    const resetGen = await h.request(`/control-api/v1/users/${local.user.id}/reset-password`, {
      method: 'POST',
      session: admin,
    });
    expect(resetGen.status).toBe(200);
    const body = (await resetGen.json()) as { generatedPassword: string; adminSessions: number; vttSessions: number };
    expect(body.generatedPassword).toBeTruthy();
    expect(body.adminSessions).toBe(1);
    expect(body.vttSessions).toBe(1);
    expect(JSON.stringify(h.store.audit)).not.toContain(body.generatedPassword);
  });

  it('guards permanent deletion with confirmation, self-delete, and last-admin checks', async () => {
    const admin = await h.sessionFor(['platform_admin']);
    const target = h.store.addUser({ email: 'gone@example.com', name: 'Gone User' });
    h.store.impactOverrides.set(target.id, { campaignsOwned: 2, charactersOwned: 1, hostedSessions: 4 });
    h.store.vttSessions.set(target.id, 2);

    const badConfirm = await h.request(`/control-api/v1/users/${target.id}`, {
      method: 'DELETE',
      session: admin,
      ...json({ confirmEmail: 'wrong@example.com' }),
    });
    expect(badConfirm.status).toBe(400);
    expect(await badConfirm.json()).toMatchObject({ error: 'confirmation_mismatch' });

    const selfDel = await h.request(`/control-api/v1/users/${admin.user.id}`, {
      method: 'DELETE',
      session: admin,
      ...json({ confirmEmail: admin.user.email }),
    });
    expect(selfDel.status).toBe(409);
    expect(await selfDel.json()).toMatchObject({ error: 'self_deletion_forbidden' });

    const okDel = await h.request(`/control-api/v1/users/${target.id}`, {
      method: 'DELETE',
      session: admin,
      ...json({ confirmEmail: 'GONE@example.com' }),
    });
    expect(okDel.status).toBe(200);
    expect(await okDel.json()).toMatchObject({
      deleted: true,
      userId: target.id,
      impact: { campaignsOwned: 2, charactersOwned: 1, hostedSessions: 4, activeVttSessions: 2 },
    });
    expect(h.store.users.has(target.id)).toBe(false);

    // Guest deletion confirms by userId
    const guest = h.store.addUser({ email: '', name: 'Guest', provider: 'guest' });
    const guestDel = await h.request(`/control-api/v1/users/${guest.id}`, {
      method: 'DELETE',
      session: admin,
      ...json({ confirmUserId: guest.id }),
    });
    expect(guestDel.status).toBe(200);
  });

  it('requires recentAuth for mutating user management routes', async () => {
    const admin = await h.sessionFor(['platform_admin']);
    h.store.sessions.get(admin.idHash)!.recentAuthAt = new Date(
      h.clock.now.getTime() - RECENT_AUTH_MS - 1000,
    );
    const res = await h.request('/control-api/v1/users', {
      method: 'POST',
      session: admin,
      ...json({ email: 'stale@example.com', name: 'Stale' }),
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: 'reauth_required' });
  });

  it('generates compatible PBKDF2 hashes and strong temporary passwords', () => {
    const pw = generateTemporaryPassword();
    expect(pw.length).toBe(16);
    expect(pw).toMatch(/[A-Z]/);
    expect(pw).toMatch(/[a-z]/);
    expect(pw).toMatch(/[0-9]/);
    expect(pw).toMatch(/[!@#$%^&*\-_=+?]/);

    const hashed = hashLocalPassword(pw);
    expect(hashed.iterations).toBe(120_000);
    expect(hashed.salt).toHaveLength(32);
    expect(hashed.hash).toHaveLength(128);
  });
});
