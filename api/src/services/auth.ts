import { SignJWT, jwtVerify } from 'jose';
import type { Response } from 'express';
import { config } from '../config.js';
import { Errors } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/passwords.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { ulid } from '../lib/ulid.js';
import { usersRepo, refreshRepo, passwordResetRepo, loginAttemptRepo, type UserRow } from '../repositories/users.js';
import { tenantsRepo, subscriptionsRepo } from '../repositories/tenants.js';
import { auditRepo } from '../repositories/platform.js';
import { sendMail } from './mail.js';
import { logger } from '../lib/logger.js';
import type { MeResponse, Role } from '@obcrm/shared';

const ACCESS_COOKIE = 'ob_access';
const REFRESH_COOKIE = 'ob_refresh';
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

interface AccessClaims { sub: string; tid: number | null; role: Role; sv: number; uid: number }

function secretKey(): Uint8Array { return new TextEncoder().encode(config().JWT_SECRET); }

export async function signAccessToken(user: UserRow): Promise<string> {
  return new SignJWT({ tid: user.tenant_id, role: user.role, sv: user.session_version, uid: user.id })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.ulid)
    .setIssuedAt()
    .setExpirationTime(`${config().ACCESS_TTL_MIN}m`)
    .sign(secretKey());
}

export async function verifyAccessToken(token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ['HS256'] });
    return { sub: payload.sub!, tid: (payload.tid as number | null) ?? null, role: payload.role as Role, sv: payload.sv as number, uid: payload.uid as number };
  } catch { return null; }
}

function cookieOpts(path: string) {
  const c = config();
  return {
    httpOnly: true, secure: c.COOKIE_SECURE, sameSite: c.COOKIE_SAMESITE as 'lax' | 'none',
    path, domain: c.COOKIE_DOMAIN || undefined,
    // CHIPS: partitioned cookies survive third-party-cookie blocking in iframe previews
    ...(c.COOKIE_SAMESITE === 'none' ? { partitioned: true } : {}),
  };
}

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string): void {
  res.cookie(ACCESS_COOKIE, accessToken, { ...cookieOpts('/'), maxAge: config().ACCESS_TTL_MIN * 60_000 });
  res.cookie(REFRESH_COOKIE, refreshToken, { ...cookieOpts('/api/v1/auth'), maxAge: config().REFRESH_TTL_DAYS * 86400_000 });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, cookieOpts('/'));
  res.clearCookie(REFRESH_COOKIE, cookieOpts('/api/v1/auth'));
}

export function readRefreshCookie(req: { cookies?: Record<string, string>; body?: Record<string, unknown> }): string | undefined {
  // Bearer fallback for iframe previews where third-party cookies are blocked:
  // the SPA sends the stored refresh token in the JSON body.
  const t = req.body?.['refreshToken'];
  if (typeof t === 'string' && t.length > 0) return t;
  return req.cookies?.[REFRESH_COOKIE];
}
export function readAccessCookie(req: { cookies?: Record<string, string>; headers?: Record<string, string | string[] | undefined> }): string | undefined {
  // Authorization: Bearer <token> takes precedence over the cookie (iframe fallback).
  const auth = req.headers?.['authorization'];
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return req.cookies?.[ACCESS_COOKIE];
}

async function issueRefresh(user: UserRow, familyId: string, ip?: string, ua?: string): Promise<string> {
  const token = randomToken(32);
  const expires = new Date(Date.now() + config().REFRESH_TTL_DAYS * 86400_000);
  await refreshRepo.create(user.id, familyId, sha256(token), expires, ip, ua);
  return token;
}

export interface LoginResult { user: UserRow; accessToken: string; refreshToken: string }

export async function login(username: string, password: string, ip?: string, ua?: string): Promise<LoginResult> {
  const user = await usersRepo.byUsername(username);
  // uniform error + comparable timing for unknown users
  if (!user) {
    await verifyPassword('$2b$12$C6UzMDM.H6dfI/f/IKcEe.7Q4V4hKjGm5fD0aFfXvJqZz1u2y3x4u', password); // dummy verify
    await loginAttemptRepo.record(username, null, ip, false);
    throw Errors.invalidCredentials();
  }
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    await loginAttemptRepo.record(username, user.tenant_id, ip, false);
    throw Errors.locked(new Date(user.locked_until));
  }
  const ok = await verifyPassword(user.password_hash, password);
  if (!ok) {
    const willLock = user.failed_attempts + 1 >= MAX_FAILED;
    const lockUntil = willLock ? new Date(Date.now() + LOCK_MINUTES * 60_000 * Math.pow(2, Math.floor(user.failed_attempts / MAX_FAILED))) : null;
    await usersRepo.recordFailedAttempt(user.id, willLock ? lockUntil : null);
    await loginAttemptRepo.record(username, user.tenant_id, ip, false);
    if (willLock) throw Errors.locked(lockUntil!);
    throw Errors.invalidCredentials();
  }
  if (user.status !== 'active') throw Errors.forbidden('Account is disabled');
  if (user.tenant_id != null) {
    const tenant = await tenantsRepo.byId(user.tenant_id);
    if (!tenant || tenant.status === 'suspended') throw Errors.suspended();
    const sub = await subscriptionsRepo.forTenant(user.tenant_id);
    if (subscriptionsRepo.isExpired(sub)) throw Errors.expired();
  }
  await usersRepo.resetAttempts(user.id);
  await loginAttemptRepo.record(username, user.tenant_id, ip, true);

  // Single active session rule for employees: bump version + revoke old families
  if (user.role === 'employee') {
    await usersRepo.bumpSessionVersion(user.id);
    await refreshRepo.revokeAllForUser(user.id);
    user.session_version += 1;
  }
  const familyId = ulid();
  const refreshToken = await issueRefresh(user, familyId, ip, ua);
  const accessToken = await signAccessToken(user);
  await auditRepo.write({ actorId: user.id, tenantId: user.tenant_id, action: 'auth.login', entity: 'user', entityId: user.ulid, ip });
  return { user, accessToken, refreshToken };
}

/** Rotate refresh token. Reuse of a revoked token revokes the entire family (theft containment). */
export async function refresh(refreshToken: string, ip?: string, ua?: string): Promise<LoginResult> {
  const row = await refreshRepo.byHash(sha256(refreshToken));
  if (!row) throw Errors.unauthorized('Invalid refresh token');
  if (row.revoked_at) {
    // REUSE DETECTED — revoke family, force re-login everywhere in that family
    await refreshRepo.revokeFamily(row.family_id);
    await usersRepo.bumpSessionVersion(row.user_id);
    logger.warn({ userId: row.user_id, family: row.family_id }, 'refresh token reuse detected — family revoked');
    throw Errors.unauthorized('Session revoked. Please log in again.');
  }
  if (new Date(row.expires_at) <= new Date()) throw Errors.unauthorized('Refresh token expired');
  const user = await usersRepo.byId(row.user_id);
  if (!user || user.status !== 'active') throw Errors.unauthorized('Account unavailable');
  if (user.tenant_id != null) {
    const tenant = await tenantsRepo.byId(user.tenant_id);
    if (!tenant || tenant.status === 'suspended') throw Errors.suspended();
    const sub = await subscriptionsRepo.forTenant(user.tenant_id);
    if (subscriptionsRepo.isExpired(sub)) throw Errors.expired();
  }
  const newToken = await issueRefresh(user, row.family_id, ip, ua);
  const newRow = await refreshRepo.byHash(sha256(newToken));
  await refreshRepo.rotate(row.id, newRow!.id);
  const accessToken = await signAccessToken(user);
  return { user, accessToken, refreshToken: newToken };
}

export async function logout(refreshToken: string | undefined, userId: number | null, tenantId: number | null, ip?: string): Promise<void> {
  if (refreshToken) {
    const row = await refreshRepo.byHash(sha256(refreshToken));
    if (row) await refreshRepo.revokeFamily(row.family_id);
  }
  if (userId) await auditRepo.write({ actorId: userId, tenantId, action: 'auth.logout', entity: 'user', ip });
}

export async function forgotPassword(username: string, ip?: string): Promise<void> {
  const user = await usersRepo.byUsername(username);
  // uniform response; only admins (and superadmin) can self-reset — employees cannot (spec)
  if (!user || user.role === 'employee' || user.status !== 'active') return;
  const token = randomToken(32);
  await passwordResetRepo.create(user.id, sha256(token), new Date(Date.now() + 30 * 60_000));
  const link = `${config().APP_URL}/reset-password?token=${token}`;
  await sendMail(user.username.includes('@') ? user.username : `${user.username}@example.invalid`,
    'OnlineBanoCRM password reset',
    `Hello ${user.name},\n\nReset your password within 30 minutes:\n${link}\n\nIf you did not request this, ignore this email.\n\n— OnlineBanoCRM`);
  await auditRepo.write({ actorId: user.id, tenantId: user.tenant_id, action: 'auth.forgot_password', entity: 'user', entityId: user.ulid, ip });
}

export async function resetPassword(token: string, newPassword: string, ip?: string): Promise<void> {
  const row = await passwordResetRepo.byHash(sha256(token));
  if (!row || row.used_at || new Date(row.expires_at) <= new Date()) throw Errors.validation('Reset link is invalid or expired');
  const user = await usersRepo.byId(row.user_id);
  if (!user || user.role === 'employee') throw Errors.validation('Reset link is invalid or expired');
  await usersRepo.update(user.id, { password_hash: await hashPassword(newPassword) });
  await usersRepo.bumpSessionVersion(user.id);
  await refreshRepo.revokeAllForUser(user.id);
  await passwordResetRepo.markUsed(row.id);
  await auditRepo.write({ actorId: user.id, tenantId: user.tenant_id, action: 'auth.reset_password', entity: 'user', entityId: user.ulid, ip });
}

export async function buildMe(user: UserRow): Promise<MeResponse> {
  let tenantName: string | null = null;
  let subscription: MeResponse['subscription'] = null;
  if (user.tenant_id != null) {
    const tenant = await tenantsRepo.byId(user.tenant_id);
    tenantName = tenant?.name ?? null;
    const sub = await subscriptionsRepo.forTenant(user.tenant_id);
    if (sub) {
      const expiresAt = sub.expires_at ? new Date(sub.expires_at).toISOString() : null;
      const daysLeft = expiresAt ? Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400_000) : null;
      subscription = { plan: sub.plan_code!, expiresAt, daysLeft, expired: subscriptionsRepo.isExpired(sub) };
    }
  }
  return {
    id: user.ulid, username: user.username, name: user.name, role: user.role,
    tenantId: user.tenant_id != null ? (await tenantsRepo.byId(user.tenant_id))!.ulid : null,
    tenantName, theme: user.theme_pref, subscription,
  };
}
