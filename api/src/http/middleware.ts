import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { randomUUID } from 'node:crypto';
import { ZodError, type ZodSchema } from 'zod';
import { requestContext, ctx } from '../lib/context.js';
import { Errors, AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { verifyAccessToken, readAccessCookie } from '../services/auth.js';
import { usersRepo, type UserRow } from '../repositories/users.js';
import { tenantsRepo, subscriptionsRepo } from '../repositories/tenants.js';
import type { Role } from '@obcrm/shared';
import { config } from '../config.js';

declare module 'express-serve-static-core' {
  interface Request { user?: UserRow; tenantId?: number; }
}

export function requestContextMw(req: Request, res: Response, next: NextFunction): void {
  const requestId = (req.headers['x-request-id'] as string)?.slice(0, 40) || randomUUID();
  res.setHeader('X-Request-Id', requestId);
  requestContext.run({ requestId }, () => {
    const start = Date.now();
    res.on('finish', () => {
      const c = ctx();
      logger.info({
        requestId, method: req.method, path: req.path, status: res.statusCode,
        ms: Date.now() - start, tenantId: c.tenantId ?? null, userId: c.userId ?? null,
      }, 'request');
    });
    next();
  });
}

/** CSRF defence: custom header required on mutations + Origin check (plan §6.1). */
export function csrfMw(req: Request, _res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  // public webhook/capture endpoints are signature/key-gated, not cookie-authenticated
  if (req.path.startsWith('/api/v1/public/')) return next();
  if (req.headers['x-requested-with'] !== 'XMLHttpRequest') return next(Errors.forbidden('Missing CSRF header'));
  const origin = req.headers.origin;
  if (origin) {
    try {
      const o = new URL(origin);
      const allowed = new URL(config().APP_URL);
      const sameHost = o.host === req.headers.host || o.host === allowed.host;
      if (!sameHost) return next(Errors.forbidden('Origin not allowed'));
    } catch { return next(Errors.forbidden('Invalid origin')); }
  }
  next();
}

export function validateBody<T>(schema: ZodSchema<T>): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) fields[issue.path.join('.') || '_'] = issue.message;
      return next(Errors.validation('Validation failed', fields));
    }
    req.body = parsed.data;
    next();
  };
}

export function authenticate(required = true): RequestHandler {
  return async (req, _res, next) => {
    try {
      const token = readAccessCookie(req);
      if (!token) { if (required) throw Errors.unauthorized(); return next(); }
      const claims = await verifyAccessToken(token);
      if (!claims) { if (required) throw Errors.unauthorized('Session expired'); return next(); }
      const user = await usersRepo.byId(claims.uid);
      if (!user || user.status !== 'active' || user.session_version !== claims.sv) {
        if (required) throw Errors.unauthorized('Session revoked'); return next();
      }
      req.user = user;
      req.tenantId = user.tenant_id ?? undefined;
      const c = ctx();
      c.userId = user.id; c.userUlid = user.ulid; c.tenantId = user.tenant_id; c.role = user.role;
      next();
    } catch (e) { next(e); }
  };
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(Errors.unauthorized());
    if (!roles.includes(req.user.role)) return next(Errors.forbidden());
    next();
  };
}

/** Tenant guard: active tenant + unexpired subscription; scope comes from the token only. */
export function tenantGuard(req: Request, _res: Response, next: NextFunction): void {
  (async () => {
    if (!req.user) throw Errors.unauthorized();
    if (req.user.role === 'superadmin') throw Errors.forbidden('SuperAdmin uses /admin routes');
    if (!req.tenantId) throw Errors.forbidden();
    const tenant = await tenantsRepo.byId(req.tenantId);
    if (!tenant || tenant.status === 'suspended') throw Errors.suspended();
    const sub = await subscriptionsRepo.forTenant(req.tenantId);
    if (subscriptionsRepo.isExpired(sub)) throw Errors.expired();
    next();
  })().catch(next);
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = ctx().requestId;
  if (err instanceof AppError) {
    if (err.status === 429) res.setHeader('Retry-After', err.message.match(/(\d+)s/)?.[1] ?? '60');
    res.status(err.status).json({ error: { code: err.code, message: err.message, requestId, fields: err.fields } });
    return;
  }
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of err.issues) fields[issue.path.join('.') || '_'] = issue.message;
    res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Validation failed', requestId, fields } });
    return;
  }
  logger.error({ err, requestId, path: req.path }, 'unhandled error');
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.', requestId } });
}
