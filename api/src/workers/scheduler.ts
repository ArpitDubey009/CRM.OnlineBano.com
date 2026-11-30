import cron from 'node-cron';
import { jobsRepo, integrationsRepo, notificationsRepo, eventsRepo, statsRepo, auditRepo } from '../repositories/platform.js';
import { subscriptionsRepo, tenantsRepo } from '../repositories/tenants.js';
import { usersRepo, refreshRepo } from '../repositories/users.js';
import { presenceRepo } from '../repositories/platform.js';
import { logger } from '../lib/logger.js';
import { sendMail } from '../services/mail.js';
import { getDb, utcNow } from '../db.js';

const tasks: cron.ScheduledTask[] = [];

/** Expiry alerts: T-3 days, daily until resolved — SuperAdmin + Admin (plan §10/§11). */
export async function runExpiryAlerts(): Promise<number> {
  await subscriptionsRepo.markExpired();
  const expiring = await subscriptionsRepo.expiringWithin(3);
  let sent = 0;
  for (const row of expiring) {
    const daysLeft = Math.max(0, Math.ceil((new Date(row.expires_at).getTime() - Date.now()) / 86400_000));
    const title = `Subscription expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}: ${row.tenant_name}`;
    // dedupe: one alert per tenant per day
    const db = getDb();
    const today = utcNow().slice(0, 10);
    const existing = await db('notifications').where({ tenant_id: row.tenant_id, kind: 'subscription.expiring' }).whereRaw('DATE(created_at) = ?', [today]).first();
    if (existing) continue;
    await notificationsRepo.create({ tenantId: row.tenant_id, userId: null, kind: 'subscription.expiring', title, body: 'Renew to keep access. Contact OnlineBano.' });
    await notificationsRepo.create({ tenantId: null, userId: null, kind: 'subscription.expiring', title: `[SuperAdmin] ${title}`, body: `Client: ${row.tenant_name}` });
    const users = await usersRepo.listByTenant(row.tenant_id);
    const admin = users.find((u) => u.role === 'admin');
    if (admin?.username.includes('@')) await sendMail(admin.username, title, `Your OnlineBanoCRM subscription expires on ${new Date(row.expires_at).toDateString()}. Contact OnlineBano to renew.`);
    sent++;
  }
  return sent;
}

export async function runRetention(): Promise<void> {
  const db = getDb();
  await eventsRepo.purgePayloads(30);           // raw webhook payloads: 30 days
  await refreshRepo.cleanup();                  // expired tokens + 7 days
  await presenceRepo.cleanup(7);
  await jobsRepo.cleanupDone(7);
  // duplicate-hit payloads: 90 days
  const cutoff90 = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 23).replace('T', ' ');
  await db('lead_duplicate_hits').where('created_at', '<', cutoff90).update({ incoming_payload: null });
  // audit logs: 12 months
  const cutoff365 = new Date(Date.now() - 365 * 86400_000).toISOString().slice(0, 23).replace('T', ' ');
  await db('audit_logs').where('created_at', '<', cutoff365).delete();
  // leads: per-tenant retention (default 24 months)
  const tenants = await db('tenants').whereNull('deleted_at').select('id');
  for (const t of tenants) {
    const setting = await db('settings').where({ tenant_id: t.id, key: 'retention_months' }).first();
    const months = Math.min(36, Math.max(6, Number(setting?.value ?? 24)));
    const cutoff = new Date(Date.now() - months * 30 * 86400_000).toISOString().slice(0, 23).replace('T', ' ');
    const old = await db('leads').where({ tenant_id: t.id }).where('created_at', '<', cutoff).whereNull('deleted_at').select('id');
    if (old.length) {
      const ids = old.map((l) => l.id);
      await db('lead_remarks').whereIn('lead_id', ids).delete();
      await db('lead_activity').whereIn('lead_id', ids).delete();
      await db('lead_duplicate_hits').whereIn('matched_lead_id', ids).delete();
      await db('leads').whereIn('id', ids).delete();
      logger.info({ tenantId: t.id, purged: ids.length }, 'retention purge');
    }
  }
}

export async function enqueuePollers(): Promise<void> {
  const connected = await integrationsRepo.allConnected();
  for (const i of connected) {
    if (i.provider === 'google_sheet') await jobsRepo.enqueue('poll.google_sheet', {}, { tenantId: i.tenant_id });
    else if (i.provider === 'email') await jobsRepo.enqueue('poll.imap', {}, { tenantId: i.tenant_id });
    else if (i.provider === 'indiamart') await jobsRepo.enqueue('poll.indiamart', {}, { tenantId: i.tenant_id });
  }
}

export async function rebuildAllStats(): Promise<void> {
  const tenants = await tenantsRepo.listAll();
  for (const t of tenants) await statsRepo.rebuild(t.id);
}

export function startScheduler(): void {
  // minute-level work in-process (host cron minimum is 15 min — plan §11)
  tasks.push(cron.schedule('*/5 * * * *', () => { void enqueuePollers().catch((e) => logger.error({ err: e }, 'poller enqueue failed')); }));
  tasks.push(cron.schedule('0 7 * * *', () => { void runExpiryAlerts().then((n) => logger.info({ alerts: n }, 'expiry alerts ran')).catch((e) => logger.error({ err: e }, 'expiry alerts failed')); }, { timezone: 'Asia/Kolkata' }));
  tasks.push(cron.schedule('30 2 * * *', () => { void rebuildAllStats().catch((e) => logger.error({ err: e }, 'stats rebuild failed')); }, { timezone: 'Asia/Kolkata' }));
  tasks.push(cron.schedule('0 3 * * *', () => { void runRetention().catch((e) => logger.error({ err: e }, 'retention failed')); }, { timezone: 'Asia/Kolkata' }));
  tasks.push(cron.schedule('0 * * * *', () => { void refreshRepo.cleanup().catch(() => undefined); }));
  tasks.push(cron.schedule('*/15 * * * *', () => { void jobsRepo.requeueStuck(10).catch(() => undefined); }));
  logger.info('scheduler started (pollers 5m, expiry 07:00 IST, stats 02:30 IST, retention 03:00 IST)');
}

export function stopScheduler(): void {
  for (const t of tasks) t.stop();
  tasks.length = 0;
}
