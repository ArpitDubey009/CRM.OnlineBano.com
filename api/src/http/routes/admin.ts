import { Router } from 'express';
import { createTenantSchema, updateTenantSchema, extendSubscriptionSchema } from '@obcrm/shared';
import { authenticate, requireRole, validateBody, csrfMw } from '../middleware.js';
import * as tenantsService from '../../services/tenants.js';
import { auditRepo, affiliatesRepo, eventsRepo, integrationsRepo, jobsRepo, notificationsRepo } from '../../repositories/platform.js';
import { usersRepo } from '../../repositories/users.js';
import { presenceRepo } from '../../repositories/platform.js';
import { Errors } from '../../lib/errors.js';
import { toIso } from '../../db.js';
import { runExpiryAlerts } from '../../workers/scheduler.js';

export const adminRouter = Router();
adminRouter.use(authenticate(), requireRole('superadmin'));

// ---------- Tenants ----------
adminRouter.get('/tenants', async (_req, res, next) => {
  try { res.json({ items: await tenantsService.listTenants() }); } catch (e) { next(e); }
});

adminRouter.post('/tenants', csrfMw, validateBody(createTenantSchema), async (req, res, next) => {
  try {
    const result = await tenantsService.createTenant(req.body, req.user!.id, req.ip);
    res.status(201).json(result);
  } catch (e) { next(e); }
});

adminRouter.patch('/tenants/:id', csrfMw, validateBody(updateTenantSchema), async (req, res, next) => {
  try { await tenantsService.updateTenant(req.params.id, req.body, req.user!.id, req.ip); res.json({ ok: true }); } catch (e) { next(e); }
});

adminRouter.post('/tenants/:id/suspend', csrfMw, async (req, res, next) => {
  try { await tenantsService.setTenantStatus(req.params.id, 'suspended', req.user!.id, req.ip); res.json({ ok: true }); } catch (e) { next(e); }
});

adminRouter.post('/tenants/:id/reactivate', csrfMw, async (req, res, next) => {
  try { await tenantsService.setTenantStatus(req.params.id, 'active', req.user!.id, req.ip); res.json({ ok: true }); } catch (e) { next(e); }
});

adminRouter.delete('/tenants/:id', csrfMw, async (req, res, next) => {
  try { await tenantsService.softDeleteTenant(req.params.id, req.user!.id, req.ip); res.json({ ok: true }); } catch (e) { next(e); }
});

adminRouter.post('/tenants/:id/extend-subscription', csrfMw, validateBody(extendSubscriptionSchema), async (req, res, next) => {
  try { await tenantsService.extendSubscription(req.params.id, req.body.plan, req.user!.id, req.ip); res.json({ ok: true }); } catch (e) { next(e); }
});

// ---------- Users & presence overview ----------
adminRouter.get('/users', async (_req, res, next) => {
  try {
    const users = await usersRepo.allWithTenants();
    const presence = await presenceRepo.allUsers();
    const pmap = new Map(presence.map((p) => [p.ulid, p.last_seen_at]));
    res.json({
      items: users.map((u) => {
        const seen = pmap.get(u.ulid);
        return {
          id: u.ulid, name: u.name, username: u.username, role: u.role, status: u.status,
          tenantName: u.tenant_name, tenantStatus: u.tenant_status,
          online: !!seen && Date.now() - new Date(seen).getTime() < 90_000,
          lastSeenAt: toIso(seen ?? null), createdAt: new Date(u.created_at).toISOString(),
        };
      }),
    });
  } catch (e) { next(e); }
});

// ---------- Audit ----------
adminRouter.get('/audit', async (req, res, next) => {
  try {
    const limit = Math.min(200, Number(req.query.limit ?? 100));
    const offset = Math.max(0, Number(req.query.offset ?? 0));
    const rows = await auditRepo.list({ limit, offset });
    res.json({
      items: rows.map((r) => ({
        id: String(r.id), action: r.action, entity: r.entity, entityId: r.entity_id,
        actorName: r.actor_name ?? 'System', actorUsername: r.actor_username, tenantName: r.tenant_name,
        before: typeof r.before === 'string' ? JSON.parse(r.before) : r.before,
        after: typeof r.after === 'string' ? JSON.parse(r.after) : r.after,
        ip: r.ip, requestId: r.request_id, createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  } catch (e) { next(e); }
});

// ---------- Affiliates ----------
adminRouter.get('/affiliates', async (_req, res, next) => {
  try {
    const rows = await affiliatesRepo.listAll();
    res.json({
      items: rows.map((a) => ({
        id: String(a.id), tenantName: a.tenant_name, contactName: a.contact_name, email: a.email,
        phone: a.phone, company: a.company, notes: a.notes, status: a.status,
        approvedAt: toIso(a.approved_at), createdAt: new Date(a.created_at).toISOString(),
      })),
    });
  } catch (e) { next(e); }
});

adminRouter.post('/affiliates/:id/approve', csrfMw, async (req, res, next) => {
  try {
    const a = await affiliatesRepo.byId(Number(req.params.id));
    if (!a) throw Errors.notFound('Affiliate application not found');
    await affiliatesRepo.setStatus(a.id, 'approved', req.user!.id);
    await auditRepo.write({ actorId: req.user!.id, tenantId: a.tenant_id, action: 'affiliate.approve', entity: 'affiliate', entityId: String(a.id), ip: req.ip });
    await notificationsRepo.create({ tenantId: a.tenant_id, userId: null, kind: 'affiliate.approved', title: 'Your affiliate application was approved 🎉', body: 'Welcome to the OnlineBano affiliate program.' });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

adminRouter.post('/affiliates/:id/reject', csrfMw, async (req, res, next) => {
  try {
    const a = await affiliatesRepo.byId(Number(req.params.id));
    if (!a) throw Errors.notFound('Affiliate application not found');
    await affiliatesRepo.setStatus(a.id, 'rejected', req.user!.id);
    await auditRepo.write({ actorId: req.user!.id, tenantId: a.tenant_id, action: 'affiliate.reject', entity: 'affiliate', entityId: String(a.id), ip: req.ip });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---------- Integration health & dead events ----------
adminRouter.get('/integration-health', async (_req, res, next) => {
  try {
    const all = await (await import('../../db.js')).getDb()('integrations as i')
      .join('tenants as t', 't.id', 'i.tenant_id')
      .select('i.*', 't.name as tenant_name').orderBy('i.tenant_id');
    const eventStats = await eventsRepo.stats();
    const jobCounts = await jobsRepo.counts();
    res.json({
      integrations: all.map((i) => ({
        id: String(i.id), tenantName: i.tenant_name, provider: i.provider, status: i.status,
        lastSyncAt: toIso(i.last_sync_at), lastError: i.last_error,
      })),
      events: eventStats.map((s) => ({ provider: s.provider, status: s.status, count: Number(s.c) })),
      jobs: jobCounts.map((j) => ({ status: j.status, count: Number(j.c) })),
    });
  } catch (e) { next(e); }
});

adminRouter.get('/dead-events', async (_req, res, next) => {
  try {
    const rows = await eventsRepo.dead();
    res.json({
      items: rows.map((r) => ({
        id: String(r.id), provider: r.provider, eventId: r.event_id, tenantId: r.tenant_id,
        status: r.status, attempts: r.attempts, lastError: r.last_error,
        receivedAt: new Date(r.received_at).toISOString(),
      })),
    });
  } catch (e) { next(e); }
});

adminRouter.post('/dead-events/:id/replay', csrfMw, async (req, res, next) => {
  try {
    const db = (await import('../../db.js')).getDb();
    const row = await eventsRepo.byId(Number(req.params.id));
    if (!row || row.status !== 'dead') throw Errors.notFound('Dead event not found');
    await db('integration_events').where({ id: row.id }).update({ status: 'pending', attempts: 0, last_error: null });
    await jobsRepo.enqueue(`event.${row.provider}`, { eventId: row.id }, { tenantId: row.tenant_id ?? undefined });
    await auditRepo.write({ actorId: req.user!.id, tenantId: row.tenant_id, action: 'integration.replay_dead', entity: 'event', entityId: String(row.id), ip: req.ip });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---------- Ops helpers (demo/testing) ----------
adminRouter.post('/run-expiry-alerts', csrfMw, async (req, res, next) => {
  try { const n = await runExpiryAlerts(); res.json({ ok: true, alerts: n }); } catch (e) { next(e); }
});
