import { getDb, utcNow } from '../db.js';
import { ulid } from '../lib/ulid.js';
import type { Role } from '@obcrm/shared';

export interface UserRow {
  id: number; ulid: string; tenant_id: number | null; role: Role; username: string; name: string;
  password_hash: string; status: 'active' | 'disabled'; session_version: number;
  failed_attempts: number; locked_until: Date | null; theme_pref: 'light' | 'dark';
  created_at: Date; deleted_at: Date | null;
}

export const usersRepo = {
  async byUsername(username: string): Promise<UserRow | undefined> {
    return getDb()('users').where({ username }).whereNull('deleted_at').first();
  },
  async byId(id: number): Promise<UserRow | undefined> {
    return getDb()('users').where({ id }).whereNull('deleted_at').first();
  },
  async byUlid(u: string): Promise<UserRow | undefined> {
    return getDb()('users').where({ ulid: u }).whereNull('deleted_at').first();
  },
  async create(data: { tenantId: number | null; role: Role; username: string; name: string; passwordHash: string }): Promise<UserRow> {
    const [id] = await getDb()('users').insert({
      ulid: ulid(), tenant_id: data.tenantId, role: data.role, username: data.username,
      name: data.name, password_hash: data.passwordHash,
    });
    return (await this.byId(id))!;
  },
  async listByTenant(tenantId: number): Promise<UserRow[]> {
    return getDb()('users').where({ tenant_id: tenantId }).whereNull('deleted_at').orderBy('role').orderBy('name');
  },
  async countActiveEmployees(tenantId: number): Promise<number> {
    const r = await getDb()('users').where({ tenant_id: tenantId, role: 'employee', status: 'active' }).whereNull('deleted_at').count<{ c: number }[]>('* as c').first();
    return Number(r?.c ?? 0);
  },
  async update(id: number, patch: Partial<Pick<UserRow, 'name' | 'status' | 'password_hash' | 'theme_pref'>>): Promise<void> {
    await getDb()('users').where({ id }).update({ ...patch, updated_at: utcNow() });
  },
  async bumpSessionVersion(id: number): Promise<void> {
    await getDb()('users').where({ id }).update({ session_version: getDb().raw('session_version + 1'), updated_at: utcNow() });
  },
  async recordFailedAttempt(id: number, lockUntil: Date | null): Promise<void> {
    await getDb()('users').where({ id }).update({
      failed_attempts: getDb().raw('failed_attempts + 1'),
      locked_until: lockUntil ? lockUntil.toISOString().slice(0, 23).replace('T', ' ') : null,
    });
  },
  async resetAttempts(id: number): Promise<void> {
    await getDb()('users').where({ id }).update({ failed_attempts: 0, locked_until: null });
  },
  async softDelete(id: number): Promise<void> {
    await getDb()('users').where({ id }).update({ deleted_at: utcNow(), status: 'disabled' });
  },
  async allWithTenants(): Promise<(UserRow & { tenant_name: string | null; tenant_status: string | null })[]> {
    return getDb()('users as u')
      .leftJoin('tenants as t', 't.id', 'u.tenant_id')
      .whereNull('u.deleted_at')
      .select('u.*', 't.name as tenant_name', 't.status as tenant_status')
      .orderBy('u.role').orderBy('u.name');
  },
};

export const refreshRepo = {
  async create(userId: number, familyId: string, tokenHash: string, expiresAt: Date, ip?: string, ua?: string): Promise<number> {
    const [id] = await getDb()('refresh_tokens').insert({
      user_id: userId, family_id: familyId, token_hash: tokenHash,
      expires_at: expiresAt.toISOString().slice(0, 23).replace('T', ' '),
      ip: ip?.slice(0, 45), user_agent: ua?.slice(0, 255),
    });
    return id;
  },
  async byHash(tokenHash: string) {
    return getDb()('refresh_tokens').where({ token_hash: tokenHash }).first();
  },
  async rotate(oldId: number, newId: number): Promise<void> {
    await getDb()('refresh_tokens').where({ id: oldId }).update({ revoked_at: utcNow(), replaced_by: newId });
  },
  async revokeFamily(familyId: string): Promise<void> {
    await getDb()('refresh_tokens').where({ family_id: familyId }).whereNull('revoked_at').update({ revoked_at: utcNow() });
  },
  async revokeAllForUser(userId: number): Promise<void> {
    await getDb()('refresh_tokens').where({ user_id: userId }).whereNull('revoked_at').update({ revoked_at: utcNow() });
  },
  async cleanup(): Promise<number> {
    const cutoff = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 23).replace('T', ' ');
    return getDb()('refresh_tokens').where('expires_at', '<', cutoff).delete();
  },
};

export const passwordResetRepo = {
  async create(userId: number, tokenHash: string, expiresAt: Date): Promise<void> {
    await getDb()('password_resets').insert({
      user_id: userId, token_hash: tokenHash,
      expires_at: expiresAt.toISOString().slice(0, 23).replace('T', ' '),
    });
  },
  async byHash(tokenHash: string) {
    return getDb()('password_resets').where({ token_hash: tokenHash }).first();
  },
  async markUsed(id: number): Promise<void> {
    await getDb()('password_resets').where({ id }).update({ used_at: utcNow() });
  },
};

export const loginAttemptRepo = {
  async record(username: string, tenantId: number | null, ip: string | undefined, success: boolean): Promise<void> {
    await getDb()('login_attempts').insert({ username: username.slice(0, 60), tenant_id: tenantId, ip: ip?.slice(0, 45), success });
  },
  async recentFailuresByIp(ip: string, minutes: number): Promise<number> {
    const cutoff = new Date(Date.now() - minutes * 60_000).toISOString().slice(0, 23).replace('T', ' ');
    const r = await getDb()('login_attempts').where({ ip, success: false }).where('created_at', '>', cutoff).count<{ c: number }[]>('* as c').first();
    return Number(r?.c ?? 0);
  },
};
