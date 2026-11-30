import { getDb, utcNow } from '../db.js';
import { ulid } from '../lib/ulid.js';
import type { IntegrationProvider, Platform } from '@obcrm/shared';

export const integrationsRepo = {
  async forTenant(tenantId: number) {
    return getDb()('integrations').where({ tenant_id: tenantId }).orderBy('provider');
  },
  async byProvider(tenantId: number, provider: IntegrationProvider) {
    return getDb()('integrations').where({ tenant_id: tenantId, provider }).first();
  },
  async byId(tenantId: number, id: number) {
    return getDb()('integrations').where({ tenant_id: tenantId, id }).first();
  },
  async upsert(tenantId: number, provider: IntegrationProvider, data: {
    config: Record<string, string>; secretsEncrypted: string | null; keyVersion: number;
    status: 'connected' | 'disconnected' | 'error'; consentId: number; authorizedBy: string;
  }): Promise<number> {
    const db = getDb();
    const existing = await this.byProvider(tenantId, provider);
    const payload = {
      config: JSON.stringify(data.config), secrets_encrypted: data.secretsEncrypted,
      key_version: data.keyVersion, status: data.status, consent_id: data.consentId,
      authorized_by: data.authorizedBy, connected_at: utcNow(), last_error: null,
      updated_at: utcNow(),
    };
    if (existing) { await db('integrations').where({ id: existing.id }).update(payload); return existing.id; }
    const [id] = await db('integrations').insert({ ulid: ulid(), tenant_id: tenantId, provider, ...payload });
    return id;
  },
  async disconnect(tenantId: number, id: number): Promise<void> {
    await getDb()('integrations').where({ tenant_id: tenantId, id }).update({
      status: 'disconnected', secrets_encrypted: null, updated_at: utcNow(),
    });
  },
  async markSync(tenantId: number, provider: IntegrationProvider, error: string | null, cursor?: Record<string, unknown>): Promise<void> {
    const patch: Record<string, unknown> = { last_sync_at: utcNow(), last_error: error, updated_at: utcNow() };
    if (error) patch.status = 'error';
    if (cursor) patch.cursor = JSON.stringify(cursor);
    await getDb()('integrations').where({ tenant_id: tenantId, provider }).update(patch);
  },
  async allConnected(provider?: IntegrationProvider) {
    const qb = getDb()('integrations').where({ status: 'connected' });
    if (provider) qb.andWhere({ provider });
    return qb;
  },
  async findByWebsiteKey(key: string) {
    // website capture key stored in config JSON; indexed lookup via generated search on small table
    const rows = await getDb()('integrations').where({ provider: 'website', status: 'connected' });
    return rows.find((r) => {
      try {
        const cfg = typeof r.config === 'string' ? JSON.parse(r.config || '{}') : (r.config ?? {});
        return cfg.captureKey === key;
      } catch { return false; }
    });
  },
};

export const consentRepo = {
  async create(tenantId: number, kind: string, grantedBy: string, ip?: string, ua?: string): Promise<number> {
    const [id] = await getDb()('consent_records').insert({
      tenant_id: tenantId, kind, granted_by: grantedBy, text_version: 'v1.0',
      ip: ip?.slice(0, 45), user_agent: ua?.slice(0, 255),
    });
    return id;
  },
  async revoke(id: number): Promise<void> {
    await getDb()('consent_records').where({ id }).update({ revoked_at: utcNow() });
  },
  async forTenant(tenantId: number) {
    return getDb()('consent_records').where({ tenant_id: tenantId }).orderBy('created_at', 'desc');
  },
};

export const eventsRepo = {
  /** Insert inbox event; returns null when the event id was already seen (idempotent). */
  async receive(provider: string, eventId: string, tenantId: number | null, payload: unknown, signatureOk: boolean): Promise<number | null> {
    try {
      const [id] = await getDb()('integration_events').insert({
        provider, event_id: eventId.slice(0, 190), tenant_id: tenantId,
        payload: JSON.stringify(payload ?? {}), signature_ok: signatureOk,
      });
      return id;
    } catch (e) {
      const err = e as { errno?: number };
      if (err?.errno === 1062) return null;
      throw e;
    }
  },
  async byId(id: number) { return getDb()('integration_events').where({ id }).first(); },
  async markDone(id: number, status: 'done' | 'duplicate' | 'dead', error?: string): Promise<void> {
    await getDb()('integration_events').where({ id }).update({
      status, processed_at: utcNow(), last_error: error ?? null,
      attempts: getDb().raw('attempts + 1'),
    });
  },
  async markProcessing(id: number): Promise<void> {
    await getDb()('integration_events').where({ id }).update({ status: 'processing', attempts: getDb().raw('attempts + 1') });
  },
  async dead(tenantId?: number) {
    const qb = getDb()('integration_events').where({ status: 'dead' }).orderBy('received_at', 'desc').limit(200);
    if (tenantId) qb.andWhere({ tenant_id: tenantId });
    return qb;
  },
  async stats() {
    const rows = await getDb()('integration_events').select('provider', 'status').count<{ provider: string; status: string; c: number }[]>('* as c').groupBy('provider', 'status');
    return rows;
  },
  async purgePayloads(days: number): Promise<number> {
    const cutoff = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 23).replace('T', ' ');
    return getDb()('integration_events').where('received_at', '<', cutoff).whereNotNull('payload').update({ payload: null });
  },
};

export const jobsRepo = {
  async enqueue(type: string, payload: Record<string, unknown>, opts?: { tenantId?: number; runAt?: Date }): Promise<number> {
    const [id] = await getDb()('jobs').insert({
      type, tenant_id: opts?.tenantId ?? null, payload: JSON.stringify(payload),
      run_at: (opts?.runAt ?? new Date()).toISOString().slice(0, 23).replace('T', ' '),
    });
    return id;
  },
  /** Claim due jobs atomically with FOR UPDATE SKIP LOCKED (MySQL 8 / MariaDB 10.6+). */
  async claimBatch(workerId: string, limit: number): Promise<{ id: number; type: string; tenant_id: number | null; payload: Record<string, unknown>; attempts: number }[]> {
    const db = getDb();
    return db.transaction(async (trx) => {
      const rows = await trx('jobs')
        .where({ status: 'pending' }).where('run_at', '<=', utcNow())
        .orderBy('run_at').limit(limit)
        .forUpdate().skipLocked();
      if (rows.length === 0) return [];
      const ids = rows.map((r) => r.id);
      await trx('jobs').whereIn('id', ids).update({ status: 'running', locked_at: utcNow(), locked_by: workerId });
      return rows.map((r) => ({ id: r.id, type: r.type, tenant_id: r.tenant_id, payload: typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload, attempts: r.attempts }));
    });
  },
  async complete(id: number): Promise<void> {
    await getDb()('jobs').where({ id }).update({ status: 'done', updated_at: utcNow() });
  },
  async fail(id: number, attempts: number, error: string): Promise<void> {
    const backoffMin = [1, 5, 30, 120, 720][Math.min(attempts, 4)];
    const dead = attempts >= 8;
    await getDb()('jobs').where({ id }).update({
      status: dead ? 'dead' : 'pending',
      attempts: attempts + 1,
      last_error: error.slice(0, 2000),
      run_at: new Date(Date.now() + backoffMin * 60_000).toISOString().slice(0, 23).replace('T', ' '),
      locked_at: null, locked_by: null, updated_at: utcNow(),
    });
  },
  /** Requeue jobs stuck in running (e.g. process died mid-job). */
  async requeueStuck(minutes: number): Promise<number> {
    const cutoff = new Date(Date.now() - minutes * 60_000).toISOString().slice(0, 23).replace('T', ' ');
    return getDb()('jobs').where({ status: 'running' }).where('locked_at', '<', cutoff)
      .update({ status: 'pending', locked_at: null, locked_by: null });
  },
  async counts() {
    return getDb()('jobs').select('status').count<{ status: string; c: number }[]>('* as c').groupBy('status');
  },
  async cleanupDone(days: number): Promise<number> {
    const cutoff = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 23).replace('T', ' ');
    return getDb()('jobs').where({ status: 'done' }).where('updated_at', '<', cutoff).delete();
  },
};

export const notificationsRepo = {
  async create(data: { tenantId: number | null; userId: number | null; kind: string; title: string; body?: string; payload?: Record<string, unknown> }): Promise<void> {
    await getDb()('notifications').insert({
      ulid: ulid(), tenant_id: data.tenantId, user_id: data.userId, kind: data.kind,
      title: data.title.slice(0, 200), body: data.body ?? null,
      payload: data.payload ? JSON.stringify(data.payload) : null,
    });
  },
  async forUser(userId: number, tenantId: number | null, limit = 50) {
    const qb = getDb()('notifications').where((w) => {
      w.where({ user_id: userId });
      if (tenantId != null) w.orWhere((w2) => w2.where({ tenant_id: tenantId }).whereNull('user_id'));
      else w.orWhere((w2) => w2.whereNull('tenant_id').whereNull('user_id'));
    });
    return qb.orderBy('created_at', 'desc').limit(limit);
  },
  async unreadCount(userId: number, tenantId: number | null): Promise<number> {
    const r = await getDb()('notifications').whereNull('read_at').andWhere((w) => {
      w.where({ user_id: userId });
      if (tenantId != null) w.orWhere((w2) => w2.where({ tenant_id: tenantId }).whereNull('user_id'));
      else w.orWhere((w2) => w2.whereNull('tenant_id').whereNull('user_id'));
    }).count<{ c: number }[]>('* as c').first();
    return Number(r?.c ?? 0);
  },
  async markRead(userId: number, tenantId: number | null, ids?: string[]): Promise<void> {
    const qb = getDb()('notifications').whereNull('read_at').andWhere((w) => {
      w.where({ user_id: userId });
      if (tenantId != null) w.orWhere((w2) => w2.where({ tenant_id: tenantId }).whereNull('user_id'));
    });
    if (ids?.length) qb.andWhere((w) => w.whereIn('ulid', ids).orWhereIn('id', ids.filter((i) => /^\d+$/.test(i)).map(Number)));
    await qb.update({ read_at: utcNow() });
  },
};

export const auditRepo = {
  async write(entry: { actorId: number | null; tenantId: number | null; action: string; entity: string; entityId?: string; before?: unknown; after?: unknown; ip?: string; requestId?: string }): Promise<void> {
    await getDb()('audit_logs').insert({
      actor_id: entry.actorId, tenant_id: entry.tenantId, action: entry.action, entity: entry.entity,
      entity_id: entry.entityId ?? null,
      before: entry.before ? JSON.stringify(entry.before) : null,
      after: entry.after ? JSON.stringify(entry.after) : null,
      ip: entry.ip?.slice(0, 45) ?? null, request_id: entry.requestId ?? null,
    });
  },
  async list(opts: { tenantId?: number; limit: number; offset: number }) {
    const qb = getDb()('audit_logs as a').leftJoin('users as u', 'u.id', 'a.actor_id')
      .leftJoin('tenants as t', 't.id', 'a.tenant_id')
      .select('a.*', 'u.name as actor_name', 'u.username as actor_username', 't.name as tenant_name')
      .orderBy('a.created_at', 'desc').limit(opts.limit).offset(opts.offset);
    if (opts.tenantId) qb.where('a.tenant_id', opts.tenantId);
    return qb;
  },
};

export const presenceRepo = {
  async heartbeat(userId: number, tenantId: number | null, clientInfo?: string): Promise<void> {
    const db = getDb();
    await db.raw(
      `INSERT INTO presence (user_id, tenant_id, last_seen_at, client_info) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE last_seen_at = VALUES(last_seen_at), client_info = VALUES(client_info)`,
      [userId, tenantId, utcNow(), clientInfo?.slice(0, 120) ?? null],
    );
  },
  async forTenant(tenantId: number) {
    return getDb()('presence as p').join('users as u', 'u.id', 'p.user_id')
      .where('p.tenant_id', tenantId).whereNull('u.deleted_at')
      .select('u.ulid', 'u.name', 'u.username', 'u.role', 'p.last_seen_at');
  },
  async allUsers() {
    return getDb()('users as u').leftJoin('presence as p', 'p.user_id', 'u.id')
      .whereNull('u.deleted_at')
      .select('u.ulid', 'u.name', 'u.username', 'u.role', 'u.tenant_id', 'p.last_seen_at');
  },
  async cleanup(days: number): Promise<number> {
    const cutoff = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 23).replace('T', ' ');
    return getDb()('presence').where('last_seen_at', '<', cutoff).delete();
  },
};

export const statsRepo = {
  async increment(tenantId: number, platform: Platform, day: string, field: 'total' | 'converted', delta = 1): Promise<void> {
    await getDb().raw(
      `INSERT INTO daily_lead_stats (tenant_id, day, platform, total, converted) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE ${field} = ${field} + ?`,
      [tenantId, day, platform, field === 'total' ? delta : 0, field === 'converted' ? delta : 0, delta],
    );
  },
  async range(tenantId: number, from: string, to: string) {
    return getDb()('daily_lead_stats').where({ tenant_id: tenantId })
      .where('day', '>=', from).where('day', '<=', to)
      .select('day', 'platform', 'total', 'converted').orderBy('day');
  },
  async rebuild(tenantId: number): Promise<void> {
    const db = getDb();
    const rows = await db('leads').where({ tenant_id: tenantId }).whereNull('deleted_at')
      .select(db.raw('DATE(created_at) as day'), 'platform')
      .count<{ day: string | Date; platform: Platform; c: number }[]>('* as c')
      .groupByRaw('DATE(created_at), platform');
    const conv = await db('leads').where({ tenant_id: tenantId, status: 'converted' }).whereNull('deleted_at')
      .select(db.raw('DATE(created_at) as day'), 'platform')
      .count<{ day: string | Date; platform: Platform; c: number }[]>('* as c')
      .groupByRaw('DATE(created_at), platform');
    const dayKey = (d: string | Date) => d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
    const convMap = new Map(conv.map((r) => [`${dayKey(r.day)}|${r.platform}`, Number(r.c)]));
    await db.transaction(async (trx) => {
      await trx('daily_lead_stats').where({ tenant_id: tenantId }).delete();
      for (const r of rows) {
        const day = dayKey(r.day);
        await trx('daily_lead_stats').insert({
          tenant_id: tenantId, day, platform: r.platform,
          total: Number(r.c), converted: convMap.get(`${day}|${r.platform}`) ?? 0,
        });
      }
    });
  },
  async todayNew(tenantId: number): Promise<number> {
    const today = new Date().toISOString().slice(0, 10);
    const r = await getDb()('daily_lead_stats').where({ tenant_id: tenantId, day: today }).sum<{ s: number | null }[]>('total as s').first();
    return Number(r?.s ?? 0);
  },
};

export const affiliatesRepo = {
  async create(tenantId: number, data: { contactName: string; email: string; phone: string; company?: string; notes?: string }): Promise<number> {
    const [id] = await getDb()('affiliates').insert({
      ulid: ulid(), tenant_id: tenantId, contact_name: data.contactName, email: data.email,
      phone: data.phone, company: data.company || null, notes: data.notes || null,
    });
    return id;
  },
  async forTenant(tenantId: number) {
    return getDb()('affiliates').where({ tenant_id: tenantId }).orderBy('created_at', 'desc');
  },
  async listAll() {
    return getDb()('affiliates as a').join('tenants as t', 't.id', 'a.tenant_id')
      .select('a.*', 't.name as tenant_name').orderBy('a.created_at', 'desc');
  },
  async byId(id: number) { return getDb()('affiliates').where({ id }).first(); },
  async setStatus(id: number, status: 'approved' | 'rejected', actorId: number): Promise<void> {
    await getDb()('affiliates').where({ id }).update({
      status, approved_by: actorId, approved_at: status === 'approved' ? utcNow() : null,
    });
  },
};

export const settingsRepo = {
  async get(tenantId: number, key: string, fallback: string): Promise<string> {
    const r = await getDb()('settings').where({ tenant_id: tenantId, key }).first();
    return r?.value ?? fallback;
  },
  async set(tenantId: number, key: string, value: string): Promise<void> {
    await getDb().raw(
      'INSERT INTO settings (tenant_id, `key`, value) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
      [tenantId, key, value],
    );
  },
  async all(tenantId: number) {
    return getDb()('settings').where({ tenant_id: tenantId });
  },
};
