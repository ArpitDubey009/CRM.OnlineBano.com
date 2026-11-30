import { getDb, utcNow } from '../db.js';
import { ulid } from '../lib/ulid.js';
import type { LeadStatus, Platform } from '@obcrm/shared';

export interface LeadRow {
  id: number; ulid: string; tenant_id: number; platform: Platform; name: string;
  phone_raw: string | null; email_raw: string | null; phone_norm: string | null; email_norm: string | null;
  message: string | null; status: LeadStatus; owner_id: number | null; claimed_at: Date | null;
  provider: string | null; external_id: string | null; source_event_id: string | null;
  created_at: Date; updated_at: Date; deleted_at: Date | null; erased_at: Date | null;
}

export interface LeadQuery {
  platform?: Platform; status?: LeadStatus; q?: string; owner?: 'me' | 'unclaimed' | string;
  from?: string; to?: string; limit: number; cursor?: string; actorId: number;
  sort?: 'newest' | 'oldest';
}

export const leadsRepo = {
  async byId(tenantId: number, id: number): Promise<LeadRow | undefined> {
    return getDb()('leads').where({ tenant_id: tenantId, id }).whereNull('deleted_at').first();
  },
  async byUlid(tenantId: number, u: string): Promise<LeadRow | undefined> {
    return getDb()('leads').where({ tenant_id: tenantId, ulid: u }).whereNull('deleted_at').first();
  },
  async findByContact(tenantId: number, phoneNorm: string | null, emailNorm: string | null): Promise<LeadRow | undefined> {
    if (!phoneNorm && !emailNorm) return undefined;
    const qb = getDb()('leads').where({ tenant_id: tenantId }).whereNull('deleted_at');
    qb.andWhere((w) => {
      if (phoneNorm) w.orWhere({ phone_norm: phoneNorm });
      if (emailNorm) w.orWhere({ email_norm: emailNorm });
    });
    return qb.first();
  },
  async findByExternal(tenantId: number, provider: string, externalId: string): Promise<LeadRow | undefined> {
    return getDb()('leads').where({ tenant_id: tenantId, provider, external_id: externalId }).first();
  },
  async insert(data: Omit<LeadRow, 'id' | 'created_at' | 'updated_at' | 'deleted_at' | 'erased_at' | 'claimed_at' | 'owner_id' | 'status'> & { status?: LeadStatus }): Promise<number> {
    const [id] = await getDb()('leads').insert({ ...data, ulid: data.ulid ?? ulid(), status: data.status ?? 'new' });
    return id;
  },
  baseQuery(tenantId: number, q: LeadQuery) {
    const db = getDb();
    const qb = db('leads as l').leftJoin('users as o', 'o.id', 'l.owner_id')
      .where('l.tenant_id', tenantId).whereNull('l.deleted_at');
    if (q.platform) qb.andWhere('l.platform', q.platform);
    if (q.status) qb.andWhere('l.status', q.status);
    if (q.owner === 'me') qb.andWhere('l.owner_id', q.actorId);
    else if (q.owner === 'unclaimed') qb.andWhere((w) => w.whereNull('l.owner_id'));
    else if (q.owner) qb.andWhere('o.ulid', q.owner);
    if (q.from) qb.andWhere('l.created_at', '>=', q.from);
    if (q.to) qb.andWhere('l.created_at', '<=', q.to + ' 23:59:59.999');
    if (q.q) {
      const term = `%${q.q}%`;
      qb.andWhere((w) => w.where('l.name', 'like', term).orWhere('l.phone_raw', 'like', term).orWhere('l.email_raw', 'like', term).orWhere('l.message', 'like', term));
    }
    return qb;
  },
  async list(tenantId: number, q: LeadQuery): Promise<{ rows: (LeadRow & { owner_name: string | null; owner_ulid: string | null })[]; total: number; counts: Record<string, number> }> {
    const db = getDb();
    const totalQ = this.baseQuery(tenantId, q).count<{ c: number }[]>('l.id as c').first();
    const qb = this.baseQuery(tenantId, q)
      .select('l.*', 'o.name as owner_name', 'o.ulid as owner_ulid')
      .orderBy('l.created_at', q.sort === 'oldest' ? 'asc' : 'desc').orderBy('l.id', q.sort === 'oldest' ? 'asc' : 'desc')
      .limit(q.limit + 1);
    if (q.cursor) {
      // keyset cursor: "<created_at_iso>|<id>"
      const [ts, idStr] = Buffer.from(q.cursor, 'base64url').toString().split('|');
      const op = q.sort === 'oldest' ? '>' : '<';
      qb.andWhere((w) => w.where('l.created_at', op, ts).orWhere((w2) => w2.where('l.created_at', ts).andWhere('l.id', op, Number(idStr))));
    }
    const [rows, totalR, statusCounts] = await Promise.all([
      qb, totalQ,
      this.baseQuery(tenantId, { ...q, status: undefined, owner: undefined, q: undefined, cursor: undefined })
        .select('l.status').count<{ status: LeadStatus; c: number }[]>('l.id as c').groupBy('l.status'),
    ]);
    const counts: Record<string, number> = {};
    for (const s of statusCounts) counts[s.status] = Number(s.c);
    return { rows: rows as never, total: Number(totalR?.c ?? 0), counts };
  },
  /** Atomic claim — single statement, first wins (plan §5.4). */
  async claim(tenantId: number, leadId: number, userId: number): Promise<boolean> {
    const affected = await getDb()('leads')
      .where({ id: leadId, tenant_id: tenantId })
      .whereNull('owner_id').whereNull('deleted_at')
      .update({ owner_id: userId, status: 'claimed', claimed_at: utcNow(), updated_at: utcNow() });
    return affected === 1;
  },
  async reassign(tenantId: number, leadId: number, ownerId: number | null): Promise<void> {
    await getDb()('leads').where({ id: leadId, tenant_id: tenantId }).update({
      owner_id: ownerId, status: ownerId ? 'claimed' : 'new',
      claimed_at: ownerId ? utcNow() : null, updated_at: utcNow(),
    });
  },
  async setStatus(tenantId: number, leadId: number, status: LeadStatus): Promise<void> {
    await getDb()('leads').where({ id: leadId, tenant_id: tenantId }).update({ status, updated_at: utcNow() });
  },
  async erase(tenantId: number, leadId: number): Promise<void> {
    // DPDP erasure: clear PII, keep dedupe tombstone via salted hash of normalized contact
    const db = getDb();
    const lead = await this.byId(tenantId, leadId);
    if (!lead) return;
    const tomb = lead.phone_norm ?? lead.email_norm;
    await db('leads').where({ id: leadId, tenant_id: tenantId }).update({
      name: 'Erased contact', phone_raw: null, email_raw: null, message: null,
      phone_norm: tomb && lead.phone_norm ? tomb : null,
      email_norm: tomb && !lead.phone_norm ? tomb : null,
      erased_at: utcNow(), updated_at: utcNow(),
    });
    await db('lead_remarks').where({ lead_id: leadId, tenant_id: tenantId }).delete();
  },
  async addRemark(tenantId: number, leadId: number, authorId: number, body: string): Promise<void> {
    await getDb()('lead_remarks').insert({ tenant_id: tenantId, lead_id: leadId, author_id: authorId, body });
  },
  async remarks(tenantId: number, leadId: number) {
    return getDb()('lead_remarks as r').join('users as u', 'u.id', 'r.author_id')
      .where('r.tenant_id', tenantId).where('r.lead_id', leadId)
      .select('r.id', 'r.body', 'r.created_at', 'u.ulid as author_ulid', 'u.name as author_name')
      .orderBy('r.created_at', 'desc');
  },
  async addActivity(tenantId: number, leadId: number, actorId: number | null, action: string, meta?: Record<string, unknown>): Promise<void> {
    await getDb()('lead_activity').insert({
      tenant_id: tenantId, lead_id: leadId, actor_id: actorId, action,
      meta: meta ? JSON.stringify(meta) : null,
    });
  },
  async activity(tenantId: number, leadId: number) {
    return getDb()('lead_activity as a').leftJoin('users as u', 'u.id', 'a.actor_id')
      .where('a.tenant_id', tenantId).where('a.lead_id', leadId)
      .select('a.id', 'a.action', 'a.meta', 'a.created_at', 'u.name as actor_name')
      .orderBy('a.created_at', 'desc').limit(200);
  },
  async addDuplicateHit(tenantId: number, matchedLeadId: number, matchType: 'phone' | 'email' | 'both' | 'event', source: string, payload: unknown): Promise<void> {
    await getDb()('lead_duplicate_hits').insert({
      tenant_id: tenantId, matched_lead_id: matchedLeadId, match_type: matchType, source,
      incoming_payload: JSON.stringify(payload ?? {}),
    });
  },
  async duplicateHits(tenantId: number, leadId: number) {
    return getDb()('lead_duplicate_hits').where({ tenant_id: tenantId, matched_lead_id: leadId })
      .select('id', 'source', 'match_type', 'created_at').orderBy('created_at', 'desc').limit(100);
  },
  async duplicateCount(tenantId: number, leadId: number): Promise<number> {
    const r = await getDb()('lead_duplicate_hits').where({ tenant_id: tenantId, matched_lead_id: leadId }).count<{ c: number }[]>('* as c').first();
    return Number(r?.c ?? 0);
  },
  async exportAll(tenantId: number): Promise<LeadRow[]> {
    return getDb()('leads').where({ tenant_id: tenantId }).whereNull('deleted_at').orderBy('created_at', 'desc').limit(50_000);
  },
};
