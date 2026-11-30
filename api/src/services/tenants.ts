import { Errors, isDuplicateKeyError } from '../lib/errors.js';
import { hashPassword } from '../lib/passwords.js';
import { usersRepo, refreshRepo } from '../repositories/users.js';
import { tenantsRepo, subscriptionsRepo } from '../repositories/tenants.js';
import { auditRepo, notificationsRepo, presenceRepo } from '../repositories/platform.js';
import { getDb, toIso } from '../db.js';
import type { CreateTenantInput, PresenceDTO, SubscriptionPlan } from '@obcrm/shared';
import { sendMail } from './mail.js';

export async function createTenant(input: CreateTenantInput, actorId: number, ip?: string) {
  const db = getDb();
  const existing = await usersRepo.byUsername(input.username);
  if (existing) throw Errors.conflict('USERNAME_TAKEN', 'Username is already in use');
  const passwordHash = await hashPassword(input.password);
  let tenantId: number;
  let adminUlid: string;
  try {
    const result = await db.transaction(async (trx) => {
      const tenant = await tenantsRepo.create(input.name, actorId);
      const admin = await usersRepo.create({ tenantId: tenant.id, role: 'admin', username: input.username, name: input.adminName, passwordHash });
      await subscriptionsRepo.create(tenant.id, input.plan);
      return { tenantId: tenant.id, tenantUlid: tenant.ulid, adminUlid: admin.ulid };
    });
    tenantId = result.tenantId; adminUlid = result.adminUlid;
    await auditRepo.write({ actorId, tenantId, action: 'tenant.create', entity: 'tenant', entityId: result.tenantUlid, after: { name: input.name, plan: input.plan, admin: input.username }, ip });
    return result;
  } catch (e) {
    if (isDuplicateKeyError(e)) throw Errors.conflict('USERNAME_TAKEN', 'Username is already in use');
    throw e;
  }
}

export async function listTenants() {
  const rows = await tenantsRepo.listAll();
  const presence = await presenceRepo.allUsers();
  const onlineSet = new Set(presence.filter((p) => p.last_seen_at && Date.now() - new Date(p.last_seen_at).getTime() < 90_000).map((p) => p.ulid));
  const users = await usersRepo.allWithTenants();
  return rows.map((t) => {
    const tenantUsers = users.filter((u) => u.tenant_id === t.id);
    const sub = t.expires_at ? new Date(t.expires_at) : null;
    return {
      id: t.ulid, name: t.name, status: t.status,
      adminName: t.admin_name, adminUsername: t.admin_username,
      plan: t.plan_code, expiresAt: toIso(t.expires_at),
      daysLeft: sub ? Math.ceil((sub.getTime() - Date.now()) / 86400_000) : null,
      expired: t.plan_code === 'never' ? false : (sub ? sub.getTime() <= Date.now() : true),
      employeeCount: t.employee_count, leadCount: t.lead_count,
      createdAt: new Date(t.created_at).toISOString(),
      users: tenantUsers.map((u) => ({
        id: u.ulid, name: u.name, username: u.username, role: u.role, status: u.status,
        online: onlineSet.has(u.ulid),
      })),
    };
  });
}

export async function setTenantStatus(tenantUlid: string, status: 'active' | 'suspended', actorId: number, ip?: string) {
  const tenant = await tenantsRepo.byUlid(tenantUlid);
  if (!tenant) throw Errors.notFound('Client not found');
  await tenantsRepo.update(tenant.id, { status });
  if (status === 'suspended') {
    // kill all sessions of the tenant immediately
    const users = await usersRepo.listByTenant(tenant.id);
    for (const u of users) { await usersRepo.bumpSessionVersion(u.id); await refreshRepo.revokeAllForUser(u.id); }
  }
  await auditRepo.write({ actorId, tenantId: tenant.id, action: `tenant.${status === 'suspended' ? 'suspend' : 'reactivate'}`, entity: 'tenant', entityId: tenantUlid, ip });
}

export async function extendSubscription(tenantUlid: string, plan: SubscriptionPlan, actorId: number, ip?: string) {
  const tenant = await tenantsRepo.byUlid(tenantUlid);
  if (!tenant) throw Errors.notFound('Client not found');
  const before = await subscriptionsRepo.forTenant(tenant.id);
  await subscriptionsRepo.extend(tenant.id, plan, actorId);
  const after = await subscriptionsRepo.forTenant(tenant.id);
  await auditRepo.write({ actorId, tenantId: tenant.id, action: 'subscription.extend', entity: 'subscription', entityId: tenantUlid, before: { plan: before?.plan_code, expiresAt: toIso(before?.expires_at) }, after: { plan, expiresAt: toIso(after?.expires_at) }, ip });
  await notificationsRepo.create({ tenantId: tenant.id, userId: null, kind: 'subscription.extended', title: `Subscription extended (${plan})`, body: after?.expires_at ? `New expiry: ${new Date(after.expires_at).toDateString()}` : 'Never expires' });
}

export async function updateTenant(tenantUlid: string, patch: { name?: string; adminName?: string }, actorId: number, ip?: string) {
  const tenant = await tenantsRepo.byUlid(tenantUlid);
  if (!tenant) throw Errors.notFound('Client not found');
  if (patch.name) await tenantsRepo.update(tenant.id, { name: patch.name });
  if (patch.adminName) {
    const users = await usersRepo.listByTenant(tenant.id);
    const admin = users.find((u) => u.role === 'admin');
    if (admin) await usersRepo.update(admin.id, { name: patch.adminName });
  }
  await auditRepo.write({ actorId, tenantId: tenant.id, action: 'tenant.update', entity: 'tenant', entityId: tenantUlid, after: patch, ip });
}

export async function softDeleteTenant(tenantUlid: string, actorId: number, ip?: string) {
  const tenant = await tenantsRepo.byUlid(tenantUlid);
  if (!tenant) throw Errors.notFound('Client not found');
  await setTenantStatus(tenantUlid, 'suspended', actorId, ip);
  await tenantsRepo.softDelete(tenant.id);
  await auditRepo.write({ actorId, tenantId: tenant.id, action: 'tenant.delete', entity: 'tenant', entityId: tenantUlid, ip });
}

// ---------- Employees ----------
export async function listEmployees(tenantId: number): Promise<(PresenceDTO & { status: string; id: string })[]> {
  const users = await usersRepo.listByTenant(tenantId);
  const presence = await presenceRepo.forTenant(tenantId);
  const pmap = new Map(presence.map((p) => [p.ulid, p.last_seen_at]));
  return users.filter((u) => u.role === 'employee').map((u) => {
    const seen = pmap.get(u.ulid);
    return {
      id: u.ulid, userId: u.ulid, name: u.name, username: u.username, role: u.role,
      status: u.status,
      online: !!seen && Date.now() - new Date(seen).getTime() < 90_000,
      lastSeenAt: toIso(seen ?? null),
    };
  });
}

export async function createEmployee(tenantId: number, input: { name: string; username: string; password: string }, actorId: number, ip?: string) {
  const active = await usersRepo.countActiveEmployees(tenantId);
  if (active >= 2) throw Errors.employeeLimit();
  const existing = await usersRepo.byUsername(input.username);
  if (existing) throw Errors.conflict('USERNAME_TAKEN', 'Username is already in use');
  try {
    const user = await usersRepo.create({ tenantId, role: 'employee', username: input.username, name: input.name, passwordHash: await hashPassword(input.password) });
    await auditRepo.write({ actorId, tenantId, action: 'employee.create', entity: 'user', entityId: user.ulid, after: { name: input.name, username: input.username }, ip });
    return { id: user.ulid, name: user.name, username: user.username };
  } catch (e) {
    if (isDuplicateKeyError(e)) throw Errors.conflict('USERNAME_TAKEN', 'Username is already in use');
    throw e;
  }
}

export async function updateEmployee(tenantId: number, employeeUlid: string, patch: { name?: string; status?: 'active' | 'disabled' }, actorId: number, ip?: string) {
  const user = await usersRepo.byUlid(employeeUlid);
  if (!user || user.tenant_id !== tenantId || user.role !== 'employee') throw Errors.notFound('Employee not found');
  if (patch.status === 'active' && user.status !== 'active') {
    const active = await usersRepo.countActiveEmployees(tenantId);
    if (active >= 2) throw Errors.employeeLimit();
  }
  await usersRepo.update(user.id, patch);
  if (patch.status === 'disabled') {
    await usersRepo.bumpSessionVersion(user.id);
    await refreshRepo.revokeAllForUser(user.id);
  }
  await auditRepo.write({ actorId, tenantId, action: 'employee.update', entity: 'user', entityId: employeeUlid, after: patch, ip });
}

export async function resetEmployeePassword(tenantId: number, employeeUlid: string, newPassword: string, actorId: number, ip?: string) {
  const user = await usersRepo.byUlid(employeeUlid);
  if (!user || user.tenant_id !== tenantId || user.role !== 'employee') throw Errors.notFound('Employee not found');
  await usersRepo.update(user.id, { password_hash: await hashPassword(newPassword) });
  // spec: admin-only reset ends the employee's sessions immediately
  await usersRepo.bumpSessionVersion(user.id);
  await refreshRepo.revokeAllForUser(user.id);
  await auditRepo.write({ actorId, tenantId, action: 'employee.reset_password', entity: 'user', entityId: employeeUlid, ip });
  await notificationsRepo.create({ tenantId, userId: user.id, kind: 'employee.password_reset', title: 'Your password was reset by the account admin', body: 'All your sessions were signed out. Use the new password to log in.' });
}
