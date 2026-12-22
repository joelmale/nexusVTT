import express, { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { API_RATE_LIMIT, type AppDeps } from '../deps.js';
import { auditEvent, ctx, sendError } from '../http/context.js';
import { authorization, guard } from '../http/guard.js';
import { generateTemporaryPassword, hashLocalPassword } from '../password.js';
import type { ManagedUserSummary } from '../store/types.js';

const USER_PROVIDERS = ['google', 'discord', 'local', 'guest'] as const;

const listUsersQuery = z
  .object({
    search: z.string().trim().max(200).optional(),
    provider: z.enum(USER_PROVIDERS).optional(),
    status: z.enum(['active', 'inactive']).optional(),
    limit: z.string().regex(/^\d{1,3}$/).optional(),
    offset: z.string().regex(/^\d{1,9}$/).optional(),
  })
  .strict();

const createLocalUserBody = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    name: z.string().trim().min(1).max(255),
    displayName: z.string().trim().max(255).nullable().optional(),
    password: z.string().min(8).max(128).optional(),
  })
  .strict();

const updateUserBody = z
  .object({
    name: z.string().trim().min(1).max(255).optional(),
    displayName: z.string().trim().max(255).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.displayName !== undefined ||
      value.isActive !== undefined,
    { message: 'At least one field must be provided' },
  );

const resetPasswordBody = z
  .object({
    password: z.string().min(8).max(128).optional(),
  })
  .strict();

const deleteUserBody = z
  .object({
    confirmEmail: z.string().trim().max(254).optional(),
    confirmUserId: z.string().trim().max(64).optional(),
  })
  .strict();

const userIdParam = z.guid();

const jsonBody = express.json({ limit: '4kb', strict: true, type: 'application/json' });

function parseJson(req: Request, res: Response, { allowEmpty = false } = {}): Promise<boolean> {
  if (allowEmpty && (req.headers['content-length'] === '0' || req.headers['content-length'] === undefined)) {
    if (!req.headers['content-type']) {
      req.body = {};
      return Promise.resolve(true);
    }
  }
  if (!req.is('application/json')) {
    sendError(res, 415, 'unsupported_media_type');
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    jsonBody(req, res, (error?: unknown) => {
      if (error) {
        const status = (error as { status?: number }).status === 413 ? 413 : 400;
        sendError(res, status, status === 413 ? 'payload_too_large' : 'invalid_json');
        resolve(false);
      } else {
        resolve(true);
      }
    });
  });
}

function serializeUserSummary(user: ManagedUserSummary) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    displayName: user.displayName,
    provider: user.provider,
    isActive: user.isActive,
    lastLogin: user.lastLogin ? user.lastLogin.toISOString() : null,
    createdAt: user.createdAt ? user.createdAt.toISOString() : null,
    updatedAt: user.updatedAt ? user.updatedAt.toISOString() : null,
    roles: user.roles,
  };
}

export function usersRouter(deps: AppDeps): Router {
  const router = Router();
  const usersRateLimit = rateLimit({
    windowMs: 60_000,
    limit: API_RATE_LIMIT,
    standardHeaders: false,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false, xForwardedForHeader: false },
    keyGenerator: (req, res) => {
      const context = ctx(res);
      return context.admin
        ? `s:${context.admin.session.idHash}`
        : `ip:${context.sourceIp ?? req.ip ?? 'unknown'}`;
    },
    handler: (_req, res) => {
      res.setHeader('Retry-After', '60');
      sendError(res, 429, 'rate_limited');
    },
  });
  router.use(usersRateLimit);

  router.get(
    '/users',
    guard(deps, { permission: ['users:read'], action: 'users.list', resourceType: 'user' }),
    async (req, res) => {
      const query = listUsersQuery.safeParse(req.query);
      if (!query.success) return sendError(res, 400, 'invalid_query');
      const limit = Math.min(Math.max(Number(query.data.limit ?? 25), 1), 100);
      const offset = Math.max(Number(query.data.offset ?? 0), 0);
      const result = await deps.store.listUsers({
        search: query.data.search || undefined,
        provider: query.data.provider,
        status: query.data.status,
        limit,
        offset,
      });
      res.json({
        users: result.users.map(serializeUserSummary),
        totalCount: result.totalCount,
        limit: result.limit,
        offset: result.offset,
      });
    },
  );

  router.get(
    '/users/:userId',
    guard(deps, { permission: ['users:read'], action: 'users.read', resourceType: 'user' }),
    async (req, res) => {
      const parsedId = userIdParam.safeParse(req.params.userId);
      if (!parsedId.success) return sendError(res, 400, 'invalid_user_id');
      const detail = await deps.store.getUserDetail(parsedId.data);
      if (!detail) return sendError(res, 404, 'user_not_found');
      res.json({
        user: {
          ...serializeUserSummary(detail),
          bio: detail.bio,
          avatarUrl: detail.avatarUrl,
          hasAdminIdentity: detail.hasAdminIdentity,
        },
        impact: detail.impact,
      });
    },
  );

  router.post(
    '/users',
    guard(deps, { permission: ['users:manage'], recentAuth: true, action: 'users.create', resourceType: 'user' }),
    async (req, res) => {
      if (!(await parseJson(req, res))) return;
      const body = createLocalUserBody.safeParse(req.body);
      if (!body.success) {
        await deps.store.appendAudit(
          auditEvent(res, {
            action: 'users.create',
            outcome: 'failure',
            resourceType: 'user',
            roleUsed: authorization(res).roleUsed,
            summary: { reason: 'invalid_request' },
          }),
        );
        return sendError(res, 400, 'invalid_request');
      }
      const generatedPassword = body.data.password ? undefined : generateTemporaryPassword();
      const passwordToHash = body.data.password ?? generatedPassword!;
      const hashed = hashLocalPassword(passwordToHash);
      const displayName =
        body.data.displayName === undefined
          ? body.data.name
          : body.data.displayName && body.data.displayName.length > 0
            ? body.data.displayName
            : null;
      const result = await deps.store.createLocalUser(
        {
          email: body.data.email,
          name: body.data.name,
          displayName,
          passwordHash: hashed.hash,
          passwordSalt: hashed.salt,
          passwordIterations: hashed.iterations,
        },
        {
          ...auditEvent(res, {
            action: 'users.create',
            outcome: 'success',
            resourceType: 'user',
            roleUsed: authorization(res).roleUsed,
          }),
          summary: {
            targetEmail: body.data.email,
            provider: 'local',
            generated: generatedPassword !== undefined,
          },
        },
      );
      if (result.status === 'email_exists') {
        return sendError(res, 409, 'email_exists');
      }
      res.status(201).json({
        user: serializeUserSummary(result.user),
        ...(generatedPassword ? { generatedPassword } : {}),
      });
    },
  );

  router.patch(
    '/users/:userId',
    guard(deps, { permission: ['users:manage'], recentAuth: true, action: 'users.update', resourceType: 'user' }),
    async (req, res) => {
      const parsedId = userIdParam.safeParse(req.params.userId);
      if (!parsedId.success) return sendError(res, 400, 'invalid_user_id');
      if (!(await parseJson(req, res))) return;
      const body = updateUserBody.safeParse(req.body);
      if (!body.success) {
        await deps.store.appendAudit(
          auditEvent(res, {
            action: 'users.update',
            outcome: 'failure',
            resourceType: 'user',
            resourceId: parsedId.data,
            roleUsed: authorization(res).roleUsed,
            summary: { reason: 'invalid_request' },
          }),
        );
        return sendError(res, 400, 'invalid_request');
      }
      const admin = ctx(res).admin!;
      const changedFields = Object.keys(body.data);
      const result = await deps.store.updateUser(
        {
          userId: parsedId.data,
          actorUserId: admin.user.id,
          name: body.data.name,
          displayName: body.data.displayName,
          isActive: body.data.isActive,
        },
        {
          ...auditEvent(res, {
            action: 'users.update',
            outcome: 'success',
            resourceType: 'user',
            roleUsed: authorization(res).roleUsed,
          }),
          summary: { changedFields },
        },
      );
      if (result.status === 'not_found') return sendError(res, 404, 'user_not_found');
      if (result.status === 'self_deactivation_forbidden') {
        return sendError(res, 409, 'self_deactivation_forbidden');
      }
      if (result.status === 'last_platform_admin') {
        return sendError(res, 409, 'last_platform_admin');
      }
      res.status(200).json({
        user: serializeUserSummary(result.user),
        revokedSessions: result.revokedSessions,
      });
    },
  );

  router.post(
    '/users/:userId/revoke-sessions',
    guard(deps, { permission: ['users:manage'], recentAuth: true, action: 'users.revoke_sessions', resourceType: 'user' }),
    async (req, res) => {
      const parsedId = userIdParam.safeParse(req.params.userId);
      if (!parsedId.success) return sendError(res, 400, 'invalid_user_id');
      const result = await deps.store.revokeUserSessions(
        { userId: parsedId.data },
        {
          ...auditEvent(res, {
            action: 'users.revoke_sessions',
            outcome: 'success',
            resourceType: 'user',
            roleUsed: authorization(res).roleUsed,
          }),
          summary: {},
        },
      );
      if (result.status === 'not_found') return sendError(res, 404, 'user_not_found');
      res.status(200).json({
        userId: parsedId.data,
        adminSessions: result.adminSessions,
        vttSessions: result.vttSessions,
      });
    },
  );

  router.post(
    '/users/:userId/reset-password',
    guard(deps, { permission: ['users:manage'], recentAuth: true, action: 'users.reset_password', resourceType: 'user' }),
    async (req, res) => {
      const parsedId = userIdParam.safeParse(req.params.userId);
      if (!parsedId.success) return sendError(res, 400, 'invalid_user_id');
      if (!(await parseJson(req, res, { allowEmpty: true }))) return;
      const body = resetPasswordBody.safeParse(req.body ?? {});
      if (!body.success) {
        await deps.store.appendAudit(
          auditEvent(res, {
            action: 'users.reset_password',
            outcome: 'failure',
            resourceType: 'user',
            resourceId: parsedId.data,
            roleUsed: authorization(res).roleUsed,
            summary: { reason: 'invalid_request' },
          }),
        );
        return sendError(res, 400, 'invalid_request');
      }
      const generatedPassword = body.data.password ? undefined : generateTemporaryPassword();
      const hashed = hashLocalPassword(body.data.password ?? generatedPassword!);
      const result = await deps.store.resetLocalUserPassword(
        {
          userId: parsedId.data,
          passwordHash: hashed.hash,
          passwordSalt: hashed.salt,
          passwordIterations: hashed.iterations,
        },
        {
          ...auditEvent(res, {
            action: 'users.reset_password',
            outcome: 'success',
            resourceType: 'user',
            roleUsed: authorization(res).roleUsed,
          }),
          summary: { generated: generatedPassword !== undefined },
        },
      );
      if (result.status === 'not_found') return sendError(res, 404, 'user_not_found');
      if (result.status === 'not_local_user') return sendError(res, 409, 'not_local_user');
      res.status(200).json({
        userId: parsedId.data,
        ...(generatedPassword ? { generatedPassword } : {}),
        adminSessions: result.adminSessions,
        vttSessions: result.vttSessions,
      });
    },
  );

  router.delete(
    '/users/:userId',
    guard(deps, { permission: ['users:manage'], recentAuth: true, action: 'users.delete', resourceType: 'user' }),
    async (req, res) => {
      const parsedId = userIdParam.safeParse(req.params.userId);
      if (!parsedId.success) return sendError(res, 400, 'invalid_user_id');
      if (!(await parseJson(req, res))) return;
      const body = deleteUserBody.safeParse(req.body);
      if (!body.success) {
        await deps.store.appendAudit(
          auditEvent(res, {
            action: 'users.delete',
            outcome: 'failure',
            resourceType: 'user',
            resourceId: parsedId.data,
            roleUsed: authorization(res).roleUsed,
            summary: { reason: 'invalid_request' },
          }),
        );
        return sendError(res, 400, 'invalid_request');
      }
      const detail = await deps.store.getUserDetail(parsedId.data);
      if (!detail) {
        await deps.store.appendAudit(
          auditEvent(res, {
            action: 'users.delete',
            outcome: 'failure',
            resourceType: 'user',
            resourceId: parsedId.data,
            roleUsed: authorization(res).roleUsed,
            summary: { result: 'not_found' },
          }),
        );
        return sendError(res, 404, 'user_not_found');
      }
      const expectedEmail = detail.email;
      const confirmed = expectedEmail
        ? body.data.confirmEmail?.toLowerCase() === expectedEmail.toLowerCase()
        : body.data.confirmUserId === parsedId.data;
      if (!confirmed) {
        await deps.store.appendAudit(
          auditEvent(res, {
            action: 'users.delete',
            outcome: 'failure',
            resourceType: 'user',
            resourceId: parsedId.data,
            roleUsed: authorization(res).roleUsed,
            summary: { reason: 'confirmation_mismatch' },
          }),
        );
        return sendError(res, 400, 'confirmation_mismatch');
      }
      const admin = ctx(res).admin!;
      const result = await deps.store.deleteUser(
        { userId: parsedId.data, actorUserId: admin.user.id },
        {
          ...auditEvent(res, {
            action: 'users.delete',
            outcome: 'success',
            resourceType: 'user',
            roleUsed: authorization(res).roleUsed,
          }),
          summary: {},
        },
      );
      if (result.status === 'not_found') return sendError(res, 404, 'user_not_found');
      if (result.status === 'self_deletion_forbidden') {
        return sendError(res, 409, 'self_deletion_forbidden');
      }
      if (result.status === 'last_platform_admin') {
        return sendError(res, 409, 'last_platform_admin');
      }
      res.status(200).json({
        deleted: true,
        userId: result.userId,
        impact: result.impact,
      });
    },
  );

  return router;
}
