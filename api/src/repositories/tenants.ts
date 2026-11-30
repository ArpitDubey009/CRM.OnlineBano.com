import { getDb, utcNow } from '../db.js';
import { ulid } from '../lib/ulid.js';
import { PLAN_DAYS, type SubscriptionPlan } from '@obcrm/shared';

export interface TenantRow {
  id: number; ulid: string; name: string; status: 'active' | 'suspended';
  created_by: number | null; created_at: Date; deleted_at: Date | null;
}
export interface SubscriptionRow {
  id: number; tenant_id: number; plan_id: number; starts_at: Date; expires_at: Date | null;
  status: 'active' | 'expired'; plan_code?: SubscriptionPlan; plan_label?: string;
}

export const tenantsRepo = {
  async byId(id: number): Promise<TenantRow | undefined> {
    return getDb()('tenants').where({ id }).whereNull('deleted_at').first();
  },
  async byUlid(u: string): Promise<TenantRow | undefined> {
    return getDb()('tenants').where({ ulid: u }).whereNull('deleted_at').first();
  },
  async create(name: string, createdBy: number): Promise<TenantRow> {
    const [id] = await getDb()('tenants').insert({ ulid: ulid(), name, created_by: createdBy });
    return (await this.byId(id))!;
  },
  async update(id: number, patch: { name?: string; status?: 'active' | 'suspended' }): Promise<void> {
    await getDb()('tenants').where({ id }).update({ ...patch, updated_at: utcNow() });
  },
  async softDelete(id: number): Promise<void> {
    await getDb()('tenants').where({ id }).update({ deleted_at: utcNow(), status: 'suspended' });
  },
  async listAll(): Promise<(TenantRow & { admin_name: string | null; admin_username: string | null; plan_code: SubscriptionPlan | null; expires_at: Date | null; sub_status: string | null; employee_count: number; lead_count: number })[]> {
    const db = getDb();
    const rows = await db('tenants as t')
      .leftJoin('users as a', function () { this.on('a.tenant_id', 't.id').andOn('a.role', db.raw('?', ['admin'])).andOnNull('a.deleted_at'); })
      .leftJoin('subscriptions as s', 's.tenant_id', 't.id')
      .leftJoin('subscription_plans as p', 'p.id', 's.plan_id')
      .whereNull('t.deleted_at')
      .select('t.*', 'a.name as admin_name', 'a.username as admin_username', 'p.code as plan_code', 's.expires_at', 's.status as sub_status')
      .orderBy('t.created_at', 'desc');
    // small counts (tenant count is modest); indexed per-tenant counts
    for (const r of rows) {
      const e = await db('users').where({ tenant_id: r.id, role: 'employee', status: 'active' }).whereNull('deleted_at').count<{ c: number }[]>('* as c').first();
      const l = await db('leads').where({ tenant_id: r.id }).whereNull('deleted_at').count<{ c: number }[]>('* as c').first();
      (r as Record<string, unknown>).employee_count = Number(e?.c ?? 0);
      (r as Record<string, unknown>).lead_count = Number(l?.c ?? 0);
    }
    return rows;
  },
};

export const subscriptionsRepo = {
  async forTenant(tenantId: number): Promise<SubscriptionRow | undefined> {
    return getDb()('subscriptions as s')
      .join('subscription_plans as p', 'p.id', 's.plan_id')
      .where('s.tenant_id', tenantId)
      .select('s.*', 'p.code as plan_code', 'p.label as plan_label')
      .first();
  },
  async create(tenantId: number, plan: SubscriptionPlan, startsAt = new Date()): Promise<void> {
    const db = getDb();
    const planRow = await db('subscription_plans').where({ code: plan }).first();
    const days = PLAN_DAYS[plan];
    const expires = days == null ? null : new Date(startsAt.getTime() + days * 86400_000);
    await db('subscriptions').insert({
      tenant_id: tenantId, plan_id: planRow.id,
      starts_at: startsAt.toISOString().slice(0, 23).replace('T', ' '),
      expires_at: expires ? expires.toISOString().slice(0, 23).replace('T', ' ') : null,
      status: 'active',
    });
  },
  async extend(tenantId: number, plan: SubscriptionPlan, extendedBy: number): Promise<void> {
    const db = getDb();
    const current = await this.forTenant(tenantId);
    const planRow = await db('subscription_plans').where({ code: plan }).first();
    const days = PLAN_DAYS[plan];
    // extend from max(now, current expiry); 'never' clears expiry
    const base = current?.expires_at && new Date(current.expires_at) > new Date() ? new Date(current.expires_at) : new Date();
    const expires = days == null ? null : new Date(base.getTime() + days * 86400_000);
    const patch = {
      plan_id: planRow.id,
      expires_at: expires ? expires.toISOString().slice(0, 23).replace('T', ' ') : null,
      status: 'active', extended_by: extendedBy, updated_at: utcNow(),
    };
    if (current) await db('subscriptions').where({ id: current.id }).update(patch);
    else await this.create(tenantId, plan);
  },
  async expiringWithin(days: number): Promise<{ tenant_id: number; tenant_name: string; expires_at: Date }[]> {
    const db = getDb();
    const now = utcNow();
    const limit = new Date(Date.now() + days * 86400_000).toISOString().slice(0, 23).replace('T', ' ');
    return db('subscriptions as s')
      .join('tenants as t', 't.id', 's.tenant_id')
      .whereNotNull('s.expires_at')
      .where('s.expires_at', '>', now)
      .where('s.expires_at', '<=', limit)
      .whereNull('t.deleted_at')
      .select('s.tenant_id', 't.name as tenant_name', 's.expires_at');
  },
  async markExpired(): Promise<number> {
    return getDb()('subscriptions').whereNotNull('expires_at').where('expires_at', '<=', utcNow()).where('status', 'active').update({ status: 'expired', updated_at: utcNow() });
  },
  isExpired(row: SubscriptionRow | undefined): boolean {
    if (!row) return true;
    if (row.expires_at == null) return false;
    return new Date(row.expires_at).getTime() <= Date.now();
  },
};
