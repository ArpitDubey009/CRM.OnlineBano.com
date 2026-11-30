import { Router, raw } from 'express';
import { createHash } from 'node:crypto';
import { captureSchema } from '@obcrm/shared';
import { rateLimit } from '../../lib/rateLimit.js';
import { config } from '../../config.js';
import { Errors } from '../../lib/errors.js';
import { verifyHubSignature, safeEqual } from '../../lib/crypto.js';
import { integrationsRepo, eventsRepo, jobsRepo } from '../../repositories/platform.js';
import { ingestLead } from '../../services/leads.js';
import { logger } from '../../lib/logger.js';

export const publicRouter = Router();

// ---------- Website capture (tenant key + honeypot + rate limit + idempotency) ----------
publicRouter.post('/capture/:tenantKey',
  rateLimit({ bucket: 'capture', perMinute: config().CAPTURE_RATE_PER_MIN }),
  async (req, res, next) => {
    try {
      const integration = await integrationsRepo.findByWebsiteKey(req.params.tenantKey);
      if (!integration) throw Errors.notFound('Invalid capture key');
      const parsed = captureSchema.safeParse(req.body);
      if (!parsed.success) {
        const fields: Record<string, string> = {};
        for (const i of parsed.error.issues) fields[i.path.join('.') || '_'] = i.message;
        throw Errors.validation('Validation failed', fields);
      }
      const d = parsed.data;
      if (d.website_hp) { res.json({ ok: true }); return; } // honeypot: silently accept bots
      const idem = (req.headers['idempotency-key'] as string)?.slice(0, 120) ?? d.idempotencyKey;
      if (idem) {
        const eventId = await eventsRepo.receive('website', `${integration.tenant_id}:${idem}`, integration.tenant_id, d, true);
        if (eventId === null) { res.json({ ok: true, duplicate: true }); return; }
      }
      const result = await ingestLead(integration.tenant_id, {
        platform: 'website', name: d.name, phone: d.phone || null, email: d.email || null,
        message: d.message || null, provider: 'website', externalId: idem ?? null,
      }, null, 'website_capture');
      res.status(result.duplicate ? 200 : 201).json({ ok: true, leadId: result.leadUlid, duplicate: result.duplicate });
    } catch (e) { next(e); }
  });

// ---------- Meta Lead Ads webhook (signature verified over raw body) ----------
const rawJson = raw({ type: 'application/json', limit: '2mb' });

publicRouter.get('/webhooks/meta', (req, res) => {
  const mode = req.query['hub.mode']; const token = req.query['hub.verify_token']; const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && typeof token === 'string' && safeEqual(token, config().META_VERIFY_TOKEN)) {
    res.status(200).send(String(challenge ?? ''));
  } else res.sendStatus(403);
});

publicRouter.post('/webhooks/meta', rawJson, async (req, res, next) => {
  try {
    const secret = config().META_APP_SECRET;
    const body: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
    if (secret) {
      if (!verifyHubSignature(body, req.headers['x-hub-signature-256'] as string, secret)) throw Errors.badSignature();
    } else if (config().NODE_ENV === 'production') {
      throw Errors.badSignature(); // production requires a configured secret
    }
    const payload = JSON.parse(body.toString('utf8'));
    // event id: leadgen id when present, else hash of body (retries carry identical bodies)
    const leadgenId = payload?.entry?.[0]?.changes?.[0]?.value?.leadgen_id;
    const eventId = String(leadgenId ?? payload?.event_id ?? createHash('sha256').update(body).digest('hex').slice(0, 40));
    const tenantHint = payload?.tenant_id ? Number(payload.tenant_id) : null;
    const id = await eventsRepo.receive('meta', eventId, tenantHint, payload, true);
    if (id !== null) await jobsRepo.enqueue('event.meta', { eventId: id }, { tenantId: tenantHint ?? undefined });
    res.status(200).json({ ok: true }); // ACK fast (<1s) — processing is async
  } catch (e) { next(e); }
});

// ---------- WhatsApp Cloud API webhook ----------
publicRouter.get('/webhooks/whatsapp', (req, res) => {
  const mode = req.query['hub.mode']; const token = req.query['hub.verify_token']; const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && typeof token === 'string' && safeEqual(token, config().WHATSAPP_VERIFY_TOKEN)) {
    res.status(200).send(String(challenge ?? ''));
  } else res.sendStatus(403);
});

publicRouter.post('/webhooks/whatsapp', rawJson, async (req, res, next) => {
  try {
    const secret = config().META_APP_SECRET;
    const body: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
    if (secret) {
      if (!verifyHubSignature(body, req.headers['x-hub-signature-256'] as string, secret)) throw Errors.badSignature();
    } else if (config().NODE_ENV === 'production') {
      throw Errors.badSignature();
    }
    const payload = JSON.parse(body.toString('utf8'));
    const msgId = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0]?.id;
    const eventId = String(msgId ?? createHash('sha256').update(body).digest('hex').slice(0, 40));
    const id = await eventsRepo.receive('whatsapp', eventId, null, payload, true);
    if (id !== null) await jobsRepo.enqueue('event.whatsapp', { eventId: id });
    res.status(200).json({ ok: true });
  } catch (e) { next(e); }
});

// ---------- IndiaMART push (per-tenant CRM key) ----------
publicRouter.post('/webhooks/indiamart/:tenantKey', rawJson, async (req, res, next) => {
  try {
    const body: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
    const payload = JSON.parse(body.toString('utf8') || '{}');
    // key check: integration config holds pushKey; compare with timing-safe equality
    const rows = await integrationsRepo.allConnected('indiamart');
    const match = rows.find((r) => {
      try { const cfg = typeof r.config === 'string' ? JSON.parse(r.config) : r.config; return cfg?.pushKey && safeEqual(String(cfg.pushKey), req.params.tenantKey); } catch { return false; }
    });
    if (!match) throw Errors.notFound('Invalid IndiaMART push key');
    const qid = payload?.QUERY_ID ?? payload?.UNIQUE_QUERY_ID ?? payload?.RESPONSE?.[0]?.UNIQUE_QUERY_ID;
    const eventId = String(qid ?? createHash('sha256').update(body).digest('hex').slice(0, 40));
    const id = await eventsRepo.receive('indiamart', eventId, match.tenant_id, payload, true);
    if (id !== null) await jobsRepo.enqueue('event.indiamart', { eventId: id }, { tenantId: match.tenant_id });
    res.status(200).json({ ok: true });
  } catch (e) { next(e); }
});
