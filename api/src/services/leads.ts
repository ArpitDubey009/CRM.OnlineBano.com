import { normalizeEmail, normalizePhone, type LeadDTO, type LeadDetailDTO, type LeadListResponse, type LeadStatus, type Platform } from '@obcrm/shared';
import { Errors, isDuplicateKeyError } from '../lib/errors.js';
import { ulid } from '../lib/ulid.js';
import { leadsRepo, type LeadRow } from '../repositories/leads.js';
import { usersRepo } from '../repositories/users.js';
import { statsRepo, auditRepo, notificationsRepo } from '../repositories/platform.js';
import { getDb } from '../db.js';
import { logger } from '../lib/logger.js';

export interface CanonicalLead {
  platform: Platform; name: string; phone?: string | null; email?: string | null; message?: string | null;
  provider?: string | null; externalId?: string | null; sourceEventId?: string | null;
}

export interface IngestResult { leadId: number; leadUlid: string; duplicate: boolean; matchType?: string }

/**
 * Canonical ingestion pipeline (plan §7.1): normalize → dedupe → transactional insert.
 * Every source converges here. Idempotent under retries and concurrency.
 */
export async function ingestLead(tenantId: number, input: CanonicalLead, actorId: number | null, source: string): Promise<IngestResult> {
  const phoneNorm = normalizePhone(input.phone);
  const emailNorm = normalizeEmail(input.email);
  const name = input.name.trim().slice(0, 160) || 'Unknown';

  // 1. Provider-level idempotency (webhook retries / poll overlaps)
  if (input.provider && input.externalId) {
    const existing = await leadsRepo.findByExternal(tenantId, input.provider, input.externalId);
    if (existing) {
      await leadsRepo.addDuplicateHit(tenantId, existing.id, 'event', source, input);
      return { leadId: existing.id, leadUlid: existing.ulid, duplicate: true, matchType: 'event' };
    }
  }

  // 2. Contact-level dedupe within tenant
  const match = await leadsRepo.findByContact(tenantId, phoneNorm, emailNorm);
  if (match) {
    const matchType = phoneNorm && match.phone_norm === phoneNorm && emailNorm && match.email_norm === emailNorm ? 'both'
      : phoneNorm && match.phone_norm === phoneNorm ? 'phone' : 'email';
    await leadsRepo.addDuplicateHit(tenantId, match.id, matchType as 'phone' | 'email' | 'both', source, input);
    await leadsRepo.addActivity(tenantId, match.id, null, 'lead.duplicate_received', { source, matchType });
    return { leadId: match.id, leadUlid: match.ulid, duplicate: true, matchType };
  }

  // 3. Insert (unique index is the final arbiter under concurrency)
  const leadUlid = ulid();
  let leadId: number;
  try {
    leadId = await getDb().transaction(async (trx) => {
      const [id] = await trx('leads').insert({
        ulid: leadUlid, tenant_id: tenantId, platform: input.platform, name,
        phone_raw: input.phone?.slice(0, 30) || null, email_raw: input.email?.slice(0, 190) || null,
        phone_norm: phoneNorm, email_norm: emailNorm, message: input.message?.slice(0, 4000) || null,
        provider: input.provider ?? null, external_id: input.externalId ?? null,
        source_event_id: input.sourceEventId ?? null, status: 'new',
      });
      await trx('lead_activity').insert({
        tenant_id: tenantId, lead_id: id, actor_id: actorId, action: 'lead.created',
        meta: JSON.stringify({ source, platform: input.platform }),
      });
      return id as number;
    });
  } catch (e) {
    if (isDuplicateKeyError(e)) {
      // concurrent insert won the race — record hit against the winner, never surface a 500
      const winner = (await leadsRepo.findByContact(tenantId, phoneNorm, emailNorm))
        ?? (input.provider && input.externalId ? await leadsRepo.findByExternal(tenantId, input.provider, input.externalId) : undefined);
      if (winner) {
        await leadsRepo.addDuplicateHit(tenantId, winner.id, 'phone', source, input);
        return { leadId: winner.id, leadUlid: winner.ulid, duplicate: true, matchType: 'race' };
      }
    }
    throw e;
  }

  // 4. Post-commit: stats + notifications (non-blocking failures must not lose the lead)
  try {
    const day = new Date().toISOString().slice(0, 10);
    await statsRepo.increment(tenantId, input.platform, day, 'total');
    await notificationsRepo.create({
      tenantId, userId: null, kind: 'lead.new',
      title: `New ${input.platform} lead: ${name}`,
      body: input.message?.slice(0, 140) ?? (phoneNorm ?? emailNorm ?? ''),
      payload: { leadId: leadUlid, platform: input.platform },
    });
  } catch (e) { logger.error({ err: e, tenantId, leadId }, 'post-ingest side effects failed'); }

  return { leadId, leadUlid, duplicate: false };
}

export function toLeadDTO(row: LeadRow & { owner_name?: string | null; owner_ulid?: string | null }): LeadDTO {
  return {
    id: row.ulid, platform: row.platform, name: row.name,
    phone: row.erased_at ? null : row.phone_raw, email: row.erased_at ? null : row.email_raw,
    message: row.message, status: row.status,
    ownerId: row.owner_ulid ?? null, ownerName: row.owner_name ?? null,
    claimedAt: row.claimed_at ? new Date(row.claimed_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listLeads(tenantId: number, query: Parameters<typeof leadsRepo.list>[1]): Promise<LeadListResponse> {
  const { rows, total, counts } = await leadsRepo.list(tenantId, query);
  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];
  const nextCursor = rows.length > query.limit && last
    ? Buffer.from(`${new Date(last.created_at).toISOString().slice(0, 23).replace('T', ' ')}|${last.id}`).toString('base64url')
    : null;
  return { items: page.map(toLeadDTO), nextCursor, total, counts };
}

export async function getLeadDetail(tenantId: number, leadUlid: string): Promise<LeadDetailDTO> {
  const row = await leadsRepo.byUlid(tenantId, leadUlid);
  if (!row) throw Errors.notFound('Lead not found');
  const owner = row.owner_id ? await usersRepo.byId(row.owner_id) : null;
  const [remarks, activity, hits, dupCount] = await Promise.all([
    leadsRepo.remarks(tenantId, row.id), leadsRepo.activity(tenantId, row.id),
    leadsRepo.duplicateHits(tenantId, row.id), leadsRepo.duplicateCount(tenantId, row.id),
  ]);
  return {
    ...toLeadDTO({ ...row, owner_name: owner?.name ?? null, owner_ulid: owner?.ulid ?? null }),
    duplicateCount: dupCount,
    remarks: remarks.map((r) => ({ id: String(r.id), authorId: r.author_ulid, authorName: r.author_name, body: r.body, createdAt: new Date(r.created_at).toISOString() })),
    activity: activity.map((a) => ({
      id: String(a.id), actorName: a.actor_name ?? 'System', action: a.action,
      meta: typeof a.meta === 'string' ? JSON.parse(a.meta) : a.meta, createdAt: new Date(a.created_at).toISOString(),
    })),
    duplicateHits: hits.map((h) => ({ id: String(h.id), source: h.source, matchType: h.match_type, createdAt: new Date(h.created_at).toISOString() })),
  };
}

async function requireLead(tenantId: number, leadUlid: string): Promise<LeadRow> {
  const row = await leadsRepo.byUlid(tenantId, leadUlid);
  if (!row) throw Errors.notFound('Lead not found');
  return row;
}

export async function claimLead(tenantId: number, leadUlid: string, userId: number, userUlid: string, ip?: string): Promise<LeadDTO> {
  const row = await requireLead(tenantId, leadUlid);
  if (row.owner_id === userId) return toLeadDTO({ ...row, owner_name: (await usersRepo.byId(userId))?.name, owner_ulid: userUlid });
  const won = await leadsRepo.claim(tenantId, row.id, userId);
  if (!won) {
    const current = await leadsRepo.byId(tenantId, row.id);
    const owner = current?.owner_id ? await usersRepo.byId(current.owner_id) : null;
    throw Errors.leadClaimed(owner?.name ?? 'another employee');
  }
  await leadsRepo.addActivity(tenantId, row.id, userId, 'lead.claimed', {});
  await auditRepo.write({ actorId: userId, tenantId, action: 'lead.claim', entity: 'lead', entityId: leadUlid, ip });
  const fresh = await leadsRepo.byId(tenantId, row.id);
  const me = await usersRepo.byId(userId);
  return toLeadDTO({ ...fresh!, owner_name: me?.name, owner_ulid: me?.ulid });
}

export async function addRemark(tenantId: number, leadUlid: string, actor: { id: number; role: string }, body: string): Promise<void> {
  const row = await requireLead(tenantId, leadUlid);
  // owner-only; admin override allowed (spec)
  if (actor.role !== 'admin' && row.owner_id !== actor.id) throw Errors.forbidden('Only the lead owner can add remarks');
  await leadsRepo.addRemark(tenantId, row.id, actor.id, body);
  await leadsRepo.addActivity(tenantId, row.id, actor.id, 'lead.remark_added', { preview: body.slice(0, 80) });
}

export async function setLeadStatus(tenantId: number, leadUlid: string, actor: { id: number; role: string }, status: LeadStatus, ip?: string): Promise<void> {
  const row = await requireLead(tenantId, leadUlid);
  if (actor.role !== 'admin' && row.owner_id !== actor.id) throw Errors.forbidden('Only the lead owner can change status');
  if (row.status === status) return;
  await leadsRepo.setStatus(tenantId, row.id, status);
  await leadsRepo.addActivity(tenantId, row.id, actor.id, 'lead.status_changed', { from: row.status, to: status });
  const day = new Date(row.created_at).toISOString().slice(0, 10);
  if (status === 'converted') await statsRepo.increment(tenantId, row.platform, day, 'converted');
  else if (row.status === 'converted') await statsRepo.increment(tenantId, row.platform, day, 'converted', -1);
  await auditRepo.write({ actorId: actor.id, tenantId, action: 'lead.status', entity: 'lead', entityId: leadUlid, before: { status: row.status }, after: { status }, ip });
}

export async function reassignLead(tenantId: number, leadUlid: string, adminId: number, newOwnerUlid: string | null, ip?: string): Promise<void> {
  const row = await requireLead(tenantId, leadUlid);
  let newOwnerId: number | null = null;
  if (newOwnerUlid) {
    const u = await usersRepo.byUlid(newOwnerUlid);
    if (!u || u.tenant_id !== tenantId || u.role === 'superadmin') throw Errors.validation('Invalid owner');
    newOwnerId = u.id;
  }
  await leadsRepo.reassign(tenantId, row.id, newOwnerId);
  await leadsRepo.addActivity(tenantId, row.id, adminId, 'lead.reassigned', { to: newOwnerUlid ?? 'unclaimed' });
  await auditRepo.write({ actorId: adminId, tenantId, action: 'lead.reassign', entity: 'lead', entityId: leadUlid, before: { owner: row.owner_id }, after: { owner: newOwnerId }, ip });
}

export async function eraseLead(tenantId: number, leadUlid: string, adminId: number, ip?: string): Promise<void> {
  const row = await requireLead(tenantId, leadUlid);
  await leadsRepo.erase(tenantId, row.id);
  await leadsRepo.addActivity(tenantId, row.id, adminId, 'lead.erased_dpdp', {});
  await auditRepo.write({ actorId: adminId, tenantId, action: 'lead.erase_dpdp', entity: 'lead', entityId: leadUlid, ip });
}
