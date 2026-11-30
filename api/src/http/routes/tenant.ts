import { Router } from 'express';
import { stringify } from 'csv-stringify/sync';
import { parse } from 'csv-parse/sync';
import { createHash } from 'node:crypto';
import {
  createEmployeeSchema, updateEmployeeSchema, resetEmployeePasswordSchema,
  quickAddLeadSchema, remarkSchema, leadStatusSchema, reassignSchema,
  connectIntegrationSchema, affiliateSchema, csvPreviewSchema, PLATFORMS,
  type Platform, type LeadStatus,
} from '@obcrm/shared';
import { authenticate, requireRole, tenantGuard, validateBody, csrfMw } from '../middleware.js';
import { rateLimit } from '../../lib/rateLimit.js';
import * as tenantsService from '../../services/tenants.js';
import * as leadsService from '../../services/leads.js';
import * as dashboardService from '../../services/dashboard.js';
import * as integrationsService from '../../services/integrations.js';
import { leadsRepo } from '../../repositories/leads.js';
import { affiliatesRepo, notificationsRepo, presenceRepo, settingsRepo, auditRepo, consentRepo } from '../../repositories/platform.js';
import { usersRepo } from '../../repositories/users.js';
import { Errors } from '../../lib/errors.js';
import { config } from '../../config.js';
import { getDb } from '../../db.js';

export const tenantRouter = Router();
tenantRouter.use(authenticate(), requireRole('admin', 'employee'), tenantGuard);

const tid = (req: { tenantId?: number }) => req.tenantId!;

// ---------- Dashboard ----------
tenantRouter.get('/dashboard/summary', async (req, res, next) => {
  try {
    const to = String(req.query.to ?? new Date().toISOString().slice(0, 10));
    const from = String(req.query.from ?? new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw Errors.validation('Invalid date range');
    res.json(await dashboardService.dashboardSummary(tid(req), from, to));
  } catch (e) { next(e); }
});

tenantRouter.get('/dashboard/series', async (req, res, next) => {
  try {
    const to = String(req.query.to ?? new Date().toISOString().slice(0, 10));
    const from = String(req.query.from ?? new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10));
    res.json({ items: await dashboardService.dailySeries(tid(req), from, to) });
  } catch (e) { next(e); }
});

// ---------- Leads ----------
tenantRouter.get('/leads', async (req, res, next) => {
  try {
    const platform = req.query.platform as Platform | undefined;
    if (platform && !PLATFORMS.includes(platform)) throw Errors.validation('Invalid platform');
    const status = req.query.status as LeadStatus | undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
    const result = await leadsService.listLeads(tid(req), {
      platform, status, q: req.query.q ? String(req.query.q).slice(0, 120) : undefined,
      owner: req.query.owner ? String(req.query.owner) : undefined,
      from: req.query.from ? String(req.query.from) : undefined,
      to: req.query.to ? String(req.query.to) : undefined,
      limit, cursor: req.query.cursor ? String(req.query.cursor) : undefined,
      actorId: req.user!.id, sort: req.query.sort === 'oldest' ? 'oldest' : 'newest',
    });
    res.json(result);
  } catch (e) { next(e); }
});

tenantRouter.get('/leads/export', requireRole('admin'), async (req, res, next) => {
  try {
    const rows = await leadsRepo.exportAll(tid(req));
    const guard = (v: string | null) => {
      if (v == null) return '';
      return /^[=+\-@]/.test(v) ? `'${v}` : v; // CSV formula-injection guard
    };
    const csv = stringify(rows.map((r) => ({
      id: r.ulid, platform: r.platform, name: guard(r.name), phone: guard(r.phone_raw), email: guard(r.email_raw),
      message: guard(r.message), status: r.status, created_at: new Date(r.created_at).toISOString(),
    })), { header: true });
    await auditRepo.write({ actorId: req.user!.id, tenantId: tid(req), action: 'lead.export_csv', entity: 'lead', ip: req.ip });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="leads-export.csv"');
    res.send(csv);
  } catch (e) { next(e); }
});

tenantRouter.get('/leads/:id', async (req, res, next) => {
  try { res.json(await leadsService.getLeadDetail(tid(req), req.params.id)); } catch (e) { next(e); }
});

tenantRouter.post('/leads', csrfMw, validateBody(quickAddLeadSchema), async (req, res, next) => {
  try {
    const result = await leadsService.ingestLead(tid(req), {
      platform: req.body.platform, name: req.body.name, phone: req.body.phone || null,
      email: req.body.email || null, message: req.body.message || null,
    }, req.user!.id, 'quick_add');
    if (result.duplicate) throw Errors.duplicateLead(result.leadUlid);
    res.status(201).json({ id: result.leadUlid });
  } catch (e) { next(e); }
});

tenantRouter.post('/leads/:id/claim', csrfMw, async (req, res, next) => {
  try { res.json(await leadsService.claimLead(tid(req), req.params.id, req.user!.id, req.user!.ulid, req.ip)); } catch (e) { next(e); }
});

tenantRouter.post('/leads/:id/remarks', csrfMw, validateBody(remarkSchema), async (req, res, next) => {
  try {
    await leadsService.addRemark(tid(req), req.params.id, { id: req.user!.id, role: req.user!.role }, req.body.body);
    res.status(201).json({ ok: true });
  } catch (e) { next(e); }
});

tenantRouter.patch('/leads/:id/status', csrfMw, validateBody(leadStatusSchema), async (req, res, next) => {
  try {
    await leadsService.setLeadStatus(tid(req), req.params.id, { id: req.user!.id, role: req.user!.role }, req.body.status, req.ip);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

tenantRouter.post('/leads/:id/reassign', csrfMw, requireRole('admin'), validateBody(reassignSchema), async (req, res, next) => {
  try {
    await leadsService.reassignLead(tid(req), req.params.id, req.user!.id, req.body.ownerId, req.ip);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

tenantRouter.post('/leads/:id/erase', csrfMw, requireRole('admin'), async (req, res, next) => {
  try {
    await leadsService.eraseLead(tid(req), req.params.id, req.user!.id, req.ip);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---------- CSV import (preview → commit) ----------
const csvPreviews = new Map<string, { tenantId: number; hash: string; rows: number; expires: number }>();

tenantRouter.post('/imports/csv/preview', csrfMw, requireRole('admin'), validateBody(csvPreviewSchema), async (req, res, next) => {
  try {
    const { csv, platform, mapping } = req.body;
    if (csv.length > 8_000_000) throw Errors.validation('CSV too large (max 8 MB)');
    let records: Record<string, string>[];
    try {
      records = parse(csv, { columns: true, skip_empty_lines: true, trim: true, relax_column_count: true });
    } catch (e) { throw Errors.validation(`CSV parse error: ${(e as Error).message.slice(0, 120)}`); }
    if (records.length > 5000) throw Errors.validation('Maximum 5,000 rows per import');
    if (!records.length) throw Errors.validation('CSV has no data rows');
    if (!(mapping.name in records[0])) throw Errors.validation(`Column "${mapping.name}" not found in CSV header`);
    const valid: { name: string; phone: string | null; email: string | null; message: string | null }[] = [];
    const errors: { row: number; error: string }[] = [];
    let duplicates = 0;
    const { normalizePhone, normalizeEmail } = await import('@obcrm/shared');
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      const name = r[mapping.name]?.trim();
      const phone = mapping.phone ? r[mapping.phone]?.trim() : '';
      const email = mapping.email ? r[mapping.email]?.trim() : '';
      if (!name || name.length < 2) { errors.push({ row: i + 2, error: 'Missing name' }); continue; }
      const pn = normalizePhone(phone); const en = normalizeEmail(email);
      if (!pn && !en) { errors.push({ row: i + 2, error: 'No valid phone or email' }); continue; }
      const existing = await leadsRepo.findByContact(tid(req), pn, en);
      if (existing) { duplicates++; continue; }
      valid.push({ name, phone: phone || null, email: email || null, message: mapping.message ? r[mapping.message] ?? null : null });
    }
    const hash = createHash('sha256').update(csv + JSON.stringify(mapping) + platform).digest('hex');
    const token = createHash('sha256').update(hash + tid(req) + Date.now()).digest('base64url').slice(0, 32);
    csvPreviews.set(token, { tenantId: tid(req), hash, rows: valid.length, expires: Date.now() + 30 * 60_000 });
    res.json({
      previewToken: token, totalRows: records.length, validRows: valid.length, duplicates, errors: errors.slice(0, 50),
      columns: Object.keys(records[0]), sample: valid.slice(0, 5), platform,
    });
  } catch (e) { next(e); }
});

tenantRouter.post('/imports/csv/commit', csrfMw, requireRole('admin'), async (req, res, next) => {
  try {
    const { csv, platform, mapping, previewToken } = req.body ?? {};
    const preview = csvPreviews.get(String(previewToken));
    if (!preview || preview.tenantId !== tid(req) || preview.expires < Date.now()) throw Errors.validation('Preview expired — run preview again');
    const hash = createHash('sha256').update(String(csv) + JSON.stringify(mapping) + String(platform)).digest('hex');
    if (hash !== preview.hash) throw Errors.validation('CSV changed since preview — run preview again');
    csvPreviews.delete(String(previewToken));
    const records: Record<string, string>[] = parse(String(csv), { columns: true, skip_empty_lines: true, trim: true, relax_column_count: true });
    let created = 0, duplicates = 0, skipped = 0;
    for (const r of records) {
      const name = r[mapping.name]?.trim();
      const phone = mapping.phone ? r[mapping.phone]?.trim() : '';
      const email = mapping.email ? r[mapping.email]?.trim() : '';
      if (!name || name.length < 2 || (!phone && !email)) { skipped++; continue; }
      const result = await leadsService.ingestLead(tid(req), {
        platform: platform as Platform, name, phone: phone || null, email: email || null,
        message: mapping.message ? r[mapping.message] ?? null : null,
      }, req.user!.id, 'csv_import');
      if (result.duplicate) duplicates++; else created++;
    }
    await auditRepo.write({ actorId: req.user!.id, tenantId: tid(req), action: 'lead.import_csv', entity: 'lead', after: { created, duplicates, skipped, platform }, ip: req.ip });
    res.json({ created, duplicates, skipped });
  } catch (e) { next(e); }
});

// ---------- Employees (admin only) ----------
tenantRouter.get('/employees', requireRole('admin'), async (req, res, next) => {
  try { res.json({ items: await tenantsService.listEmployees(tid(req)) }); } catch (e) { next(e); }
});

tenantRouter.post('/employees', csrfMw, requireRole('admin'), validateBody(createEmployeeSchema), async (req, res, next) => {
  try { res.status(201).json(await tenantsService.createEmployee(tid(req), req.body, req.user!.id, req.ip)); } catch (e) { next(e); }
});

tenantRouter.patch('/employees/:id', csrfMw, requireRole('admin'), validateBody(updateEmployeeSchema), async (req, res, next) => {
  try { await tenantsService.updateEmployee(tid(req), req.params.id, req.body, req.user!.id, req.ip); res.json({ ok: true }); } catch (e) { next(e); }
});

tenantRouter.post('/employees/:id/reset-password', csrfMw, requireRole('admin'), validateBody(resetEmployeePasswordSchema), async (req, res, next) => {
  try { await tenantsService.resetEmployeePassword(tid(req), req.params.id, req.body.password, req.user!.id, req.ip); res.json({ ok: true }); } catch (e) { next(e); }
});

// ---------- Integrations ----------
tenantRouter.get('/integrations', requireRole('admin'), async (req, res, next) => {
  try {
    const items = await integrationsService.listIntegrations(tid(req));
    res.json({ items, providers: integrationsService.PROVIDER_INFO });
  } catch (e) { next(e); }
});

tenantRouter.post('/integrations/connect', csrfMw, requireRole('admin'), validateBody(connectIntegrationSchema), async (req, res, next) => {
  try {
    const result = await integrationsService.connectIntegration(tid(req), req.body, req.user!.id, req.ip, req.headers['user-agent']);
    res.json({ ok: true, ...result });
  } catch (e) { next(e); }
});

tenantRouter.post('/integrations/:provider/disconnect', csrfMw, requireRole('admin'), async (req, res, next) => {
  try {
    await integrationsService.disconnectIntegration(tid(req), req.params.provider as never, req.user!.id, req.ip);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

tenantRouter.get('/integrations/consents', requireRole('admin'), async (req, res, next) => {
  try {
    const rows = await consentRepo.forTenant(tid(req));
    res.json({ items: rows.map((c) => ({ id: String(c.id), kind: c.kind, grantedBy: c.granted_by, textVersion: c.text_version, createdAt: new Date(c.created_at).toISOString(), revokedAt: c.revoked_at ? new Date(c.revoked_at).toISOString() : null })) });
  } catch (e) { next(e); }
});

// ---------- Affiliate ----------
tenantRouter.get('/affiliates', requireRole('admin'), async (req, res, next) => {
  try {
    const rows = await affiliatesRepo.forTenant(tid(req));
    res.json({ items: rows.map((a) => ({ id: String(a.id), contactName: a.contact_name, email: a.email, phone: a.phone, company: a.company, notes: a.notes, status: a.status, createdAt: new Date(a.created_at).toISOString() })) });
  } catch (e) { next(e); }
});

tenantRouter.post('/affiliates', csrfMw, requireRole('admin'), validateBody(affiliateSchema), async (req, res, next) => {
  try {
    const id = await affiliatesRepo.create(tid(req), req.body);
    await auditRepo.write({ actorId: req.user!.id, tenantId: tid(req), action: 'affiliate.apply', entity: 'affiliate', entityId: String(id), ip: req.ip });
    await notificationsRepo.create({ tenantId: null, userId: null, kind: 'affiliate.new', title: 'New affiliate application', body: `${req.body.contactName} (${req.body.email})` });
    res.status(201).json({ ok: true, id: String(id) });
  } catch (e) { next(e); }
});

// ---------- Notifications / presence / settings ----------
tenantRouter.get('/notifications', async (req, res, next) => {
  try {
    const rows = await notificationsRepo.forUser(req.user!.id, tid(req));
    const unread = await notificationsRepo.unreadCount(req.user!.id, tid(req));
    res.json({
      unread,
      items: rows.map((n) => ({
        id: n.ulid, kind: n.kind, title: n.title, body: n.body,
        payload: typeof n.payload === 'string' ? JSON.parse(n.payload) : n.payload,
        readAt: n.read_at ? new Date(n.read_at).toISOString() : null, createdAt: new Date(n.created_at).toISOString(),
      })),
    });
  } catch (e) { next(e); }
});

tenantRouter.post('/notifications/read', csrfMw, async (req, res, next) => {
  try {
    await notificationsRepo.markRead(req.user!.id, tid(req), Array.isArray(req.body?.ids) ? req.body.ids.map(String) : undefined);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

tenantRouter.post('/presence/heartbeat', csrfMw, async (req, res, next) => {
  try {
    await presenceRepo.heartbeat(req.user!.id, tid(req), req.headers['user-agent']?.slice(0, 120));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

tenantRouter.get('/presence', requireRole('admin'), async (req, res, next) => {
  try { res.json({ items: await tenantsService.listEmployees(tid(req)) }); } catch (e) { next(e); }
});

tenantRouter.get('/settings', requireRole('admin'), async (req, res, next) => {
  try {
    const rows = await settingsRepo.all(tid(req));
    const settings: Record<string, string> = { retention_months: '24' };
    for (const r of rows) settings[r.key] = r.value;
    res.json({ settings });
  } catch (e) { next(e); }
});

tenantRouter.patch('/settings', csrfMw, requireRole('admin'), async (req, res, next) => {
  try {
    const months = Number(req.body?.retention_months);
    if (!Number.isInteger(months) || months < 6 || months > 36) throw Errors.validation('Retention must be 6–36 months');
    await settingsRepo.set(tid(req), 'retention_months', String(months));
    await auditRepo.write({ actorId: req.user!.id, tenantId: tid(req), action: 'settings.update', entity: 'settings', after: { retention_months: months }, ip: req.ip });
    res.json({ ok: true });
  } catch (e) { next(e); }
});
