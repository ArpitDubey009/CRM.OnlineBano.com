import { logger } from '../lib/logger.js';
import { integrationsRepo, eventsRepo } from '../repositories/platform.js';
import { ingestLead, type CanonicalLead } from '../services/leads.js';
import { getIntegrationSecrets } from '../services/integrations.js';
import { getDb } from '../db.js';

/**
 * Provider adapters map raw inbox events → canonical leads.
 * Each returns the number of leads created (duplicates counted separately).
 */

interface MetaWebhookPayload {
  entry?: { id?: string; changes?: { field?: string; value?: { leadgen_id?: string; page_id?: string; form_id?: string } }[] }[];
  // demo/test payloads may embed lead fields directly
  demo_lead?: { name?: string; phone?: string; email?: string; message?: string; platform?: 'facebook' | 'instagram' };
}

export async function processMetaEvent(eventId: number): Promise<number> {
  const event = await eventsRepo.byId(eventId);
  if (!event) return 0;
  const payload: MetaWebhookPayload = typeof event.payload === 'string' ? JSON.parse(event.payload) : event.payload;
  let created = 0;

  // Demo path: signed test payload with embedded lead (used by tests & the in-app simulator)
  if (payload.demo_lead) {
    const tenantId = event.tenant_id;
    if (!tenantId) throw new Error('meta event without tenant');
    const d = payload.demo_lead;
    const res = await ingestLead(tenantId, {
      platform: d.platform ?? 'facebook', name: d.name ?? 'Meta lead', phone: d.phone, email: d.email,
      message: d.message, provider: 'meta', externalId: event.event_id, sourceEventId: event.event_id,
    }, null, 'meta');
    if (!res.duplicate) created++;
    return created;
  }

  // Production path: leadgen webhook → Graph API fetch with the tenant's page token
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'leadgen' || !change.value?.leadgen_id) continue;
      const pageId = change.value.page_id ?? entry.id;
      const integration = await findIntegrationByConfig('meta', 'pageId', pageId);
      if (!integration) { logger.warn({ pageId }, 'meta webhook for unknown page'); continue; }
      const secrets = getIntegrationSecrets(integration);
      const leadgenId = change.value.leadgen_id;
      let fields: Record<string, string> = {};
      if (secrets.pageAccessToken) {
        const resp = await fetch(`https://graph.facebook.com/v20.0/${leadgenId}?fields=field_data,created_time,platform&access_token=${encodeURIComponent(secrets.pageAccessToken)}`);
        if (!resp.ok) throw new Error(`Graph API ${resp.status}: ${(await resp.text()).slice(0, 200)}`);
        const data = await resp.json() as { field_data?: { name: string; values: string[] }[]; platform?: string };
        for (const f of data.field_data ?? []) fields[f.name.toLowerCase()] = f.values?.[0] ?? '';
        const platform = (data.platform === 'instagram' ? 'instagram' : 'facebook') as 'facebook' | 'instagram';
        const res = await ingestLead(integration.tenant_id, {
          platform, name: fields.full_name ?? fields.name ?? 'Meta lead',
          phone: fields.phone_number ?? fields.phone, email: fields.email,
          message: fields.message ?? null, provider: 'meta', externalId: leadgenId, sourceEventId: event.event_id,
        }, null, 'meta');
        if (!res.duplicate) created++;
      } else {
        throw new Error('meta integration missing page access token');
      }
    }
  }
  return created;
}

export async function processWhatsAppEvent(eventId: number): Promise<number> {
  const event = await eventsRepo.byId(eventId);
  if (!event) return 0;
  const payload = typeof event.payload === 'string' ? JSON.parse(event.payload) : event.payload;
  let created = 0;
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const contacts: { wa_id?: string; profile?: { name?: string } }[] = value.contacts ?? [];
      const messages: { id?: string; from?: string; type?: string; text?: { body?: string } }[] = value.messages ?? [];
      for (const msg of messages) {
        const contact = contacts.find((c) => c.wa_id === msg.from);
        const phone = msg.from ? '+' + msg.from.replace(/\D/g, '') : null;
        const phoneNumberId = value.metadata?.phone_number_id;
        const integration = phoneNumberId ? await findIntegrationByConfig('whatsapp', 'phoneNumberId', phoneNumberId) : (event.tenant_id ? await integrationsRepo.byProvider(event.tenant_id, 'whatsapp') : null);
        if (!integration) { logger.warn({ phoneNumberId }, 'whatsapp webhook for unknown number'); continue; }
        const res = await ingestLead(integration.tenant_id, {
          platform: 'whatsapp', name: contact?.profile?.name ?? 'WhatsApp lead', phone,
          message: msg.type === 'text' ? msg.text?.body : `[${msg.type ?? 'unknown'} message]`,
          provider: 'whatsapp', externalId: msg.id ?? event.event_id, sourceEventId: event.event_id,
        }, null, 'whatsapp');
        if (!res.duplicate) created++;
      }
    }
  }
  return created;
}

export async function processIndiaMartEvent(eventId: number): Promise<number> {
  const event = await eventsRepo.byId(eventId);
  if (!event) return 0;
  const payload = typeof event.payload === 'string' ? JSON.parse(event.payload) : event.payload;
  const tenantId = event.tenant_id;
  if (!tenantId) throw new Error('indiamart event without tenant');
  // Push API shape: { RESPONSE: [...] } or single lead object; Pull rows share QUERY_ID
  const rows: Record<string, string>[] = Array.isArray(payload) ? payload : (payload.RESPONSE ?? payload.leads ?? [payload]);
  let created = 0;
  for (const r of rows) {
    const queryId = r.QUERY_ID ?? r.query_id ?? r.UNIQUE_QUERY_ID;
    if (!queryId) continue;
    const res = await ingestLead(tenantId, {
      platform: 'indiamart',
      name: r.SENDER_NAME ?? r.sender_name ?? r.NAME ?? 'IndiaMART lead',
      phone: r.SENDER_MOBILE ?? r.sender_mobile ?? r.MOBILE ?? null,
      email: r.SENDER_EMAIL ?? r.sender_email ?? r.EMAIL ?? null,
      message: r.QUERY_MESSAGE ?? r.query_message ?? r.MESSAGE ?? null,
      provider: 'indiamart', externalId: String(queryId), sourceEventId: event.event_id,
    }, null, 'indiamart');
    if (!res.duplicate) created++;
  }
  return created;
}

async function findIntegrationByConfig(provider: string, key: string, value: string | undefined) {
  if (!value) return null;
  const rows = await integrationsRepo.allConnected(provider as never);
  return rows.find((r) => {
    try { const cfg = typeof r.config === 'string' ? JSON.parse(r.config) : r.config; return cfg?.[key] === value; } catch { return false; }
  }) ?? null;
}

// ---------- Pollers (enqueue jobs; actual fetch in workers) ----------

/** IndiaMART Pull API fallback — respects ≥5-min spacing and ≤7-day window (plan §7.2). */
export async function pollIndiaMart(tenantId: number): Promise<number> {
  const integration = await integrationsRepo.byProvider(tenantId, 'indiamart');
  if (!integration || integration.status !== 'connected') return 0;
  const secrets = getIntegrationSecrets(integration);
  if (!secrets.crmKey) return 0;
  const cursor = integration.cursor ? (typeof integration.cursor === 'string' ? JSON.parse(integration.cursor) : integration.cursor) : {};
  const lastPoll = cursor.lastPollAt ? new Date(cursor.lastPollAt).getTime() : 0;
  if (Date.now() - lastPoll < 5 * 60_000) return 0; // rate-limit guard: never >5 calls/min, plan uses ≥5-min spacing
  const end = new Date();
  const start = new Date(Math.max(lastPoll || Date.now() - 86400_000, Date.now() - 7 * 86400_000)); // ≤7-day window
  const fmt = (d: Date) => `${String(d.getDate()).padStart(2, '0')}-${d.toLocaleString('en', { month: 'short' })}-${d.getFullYear()}`;
  const url = `https://mapi.indiamart.com/wservce/crm/crmListing/v2/?glusr_crm_key=${encodeURIComponent(secrets.crmKey)}&start_time=${fmt(start)}&end_time=${fmt(end)}`;
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!resp.ok) throw new Error(`IndiaMART ${resp.status}`);
    const data = await resp.json() as { RESPONSE?: Record<string, string>[]; CODE?: number; MESSAGE?: string };
    if (data.CODE && data.CODE !== 200) throw new Error(`IndiaMART: ${data.MESSAGE ?? data.CODE}`);
    let created = 0;
    for (const r of data.RESPONSE ?? []) {
      const qid = r.UNIQUE_QUERY_ID ?? r.QUERY_ID;
      if (!qid) continue;
      const res = await ingestLead(tenantId, {
        platform: 'indiamart', name: r.SENDER_NAME ?? 'IndiaMART lead',
        phone: r.SENDER_MOBILE ?? null, email: r.SENDER_EMAIL ?? null, message: r.QUERY_MESSAGE ?? null,
        provider: 'indiamart', externalId: String(qid),
      }, null, 'indiamart_pull');
      if (!res.duplicate) created++;
    }
    await integrationsRepo.markSync(tenantId, 'indiamart', null, { lastPollAt: new Date().toISOString() });
    return created;
  } catch (e) {
    await integrationsRepo.markSync(tenantId, 'indiamart', (e as Error).message, { lastPollAt: new Date().toISOString() });
    throw e;
  }
}

/** Google Sheets poll — service-account JWT → access token → values.get with row watermark. */
export async function pollGoogleSheet(tenantId: number): Promise<number> {
  const integration = await integrationsRepo.byProvider(tenantId, 'google_sheet');
  if (!integration || integration.status !== 'connected') return 0;
  const cfg = typeof integration.config === 'string' ? JSON.parse(integration.config) : integration.config;
  const secrets = getIntegrationSecrets(integration);
  if (!secrets.serviceAccountJson || !cfg?.spreadsheetId) return 0;
  const cursor = integration.cursor ? (typeof integration.cursor === 'string' ? JSON.parse(integration.cursor) : integration.cursor) : {};
  const watermark: number = cursor.rowWatermark ?? 1; // row 1 = headers
  try {
    const sa = JSON.parse(secrets.serviceAccountJson) as { client_email: string; private_key: string };
    const token = await googleAccessToken(sa);
    const sheet = cfg.sheetName ?? 'Sheet1';
    const range = encodeURIComponent(`${sheet}!A${watermark + 1}:Z`);
    const resp = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${range}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000),
    });
    if (!resp.ok) throw new Error(`Sheets API ${resp.status}: ${(await resp.text()).slice(0, 150)}`);
    const data = await resp.json() as { values?: string[][] };
    const rows = data.values ?? [];
    let created = 0, processedRows = 0;
    // expected columns: name | phone | email | message (documented in UI)
    for (const row of rows) {
      processedRows++;
      const [name, phone, email, message] = row;
      if (!name || (!phone && !email)) continue;
      const res = await ingestLead(tenantId, {
        platform: 'google_sheet', name, phone: phone ?? null, email: email ?? null, message: message ?? null,
        provider: 'google_sheet', externalId: `${cfg.spreadsheetId}:${watermark + processedRows}`,
      }, null, 'google_sheet');
      if (!res.duplicate) created++;
    }
    await integrationsRepo.markSync(tenantId, 'google_sheet', null, { rowWatermark: watermark + processedRows });
    return created;
  } catch (e) {
    await integrationsRepo.markSync(tenantId, 'google_sheet', (e as Error).message);
    throw e;
  }
}

async function googleAccessToken(sa: { client_email: string; private_key: string }): Promise<string> {
  const { SignJWT, importPKCS8 } = await import('jose');
  const key = await importPKCS8(sa.private_key, 'RS256');
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/spreadsheets.readonly' })
    .setProtectedHeader({ alg: 'RS256' }).setIssuer(sa.client_email).setSubject(sa.client_email)
    .setAudience('https://oauth2.googleapis.com/token').setIssuedAt().setExpirationTime('10m').sign(key);
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) throw new Error(`Google OAuth ${resp.status}`);
  const data = await resp.json() as { access_token: string };
  return data.access_token;
}

/** IMAP poll — parses name/phone/message; unparseable mails go to manual review (never dropped). */
export async function pollImap(tenantId: number): Promise<number> {
  const integration = await integrationsRepo.byProvider(tenantId, 'email');
  if (!integration || integration.status !== 'connected') return 0;
  const cfg = typeof integration.config === 'string' ? JSON.parse(integration.config) : integration.config;
  const secrets = getIntegrationSecrets(integration);
  if (!cfg?.host || !cfg?.user || !secrets.password) return 0;
  // imapflow is loaded lazily so hosts without it can still run everything else
  let ImapFlow: new (opts: Record<string, unknown>) => {
    connect(): Promise<void>; logout(): Promise<void>;
    getMailboxLock(box: string): Promise<{ release(): void }>;
    fetch(range: string, opts: Record<string, unknown>): AsyncIterable<{ uid: number; source?: Buffer }>;
    search(query: Record<string, unknown>): Promise<number[] | false>;
  };
  try { ({ ImapFlow } = await import('imapflow' as string)); }
  catch { await integrationsRepo.markSync(tenantId, 'email', 'imapflow module not installed on host'); return 0; }
  const cursor = integration.cursor ? (typeof integration.cursor === 'string' ? JSON.parse(integration.cursor) : integration.cursor) : {};
  const lastUid: number = cursor.lastUid ?? 0;
  const client = new ImapFlow({ host: cfg.host, port: Number(cfg.port ?? 993), secure: true, auth: { user: cfg.user, pass: secrets.password }, logger: false });
  let created = 0, maxUid = lastUid;
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({ uid: `${lastUid + 1}:*` });
      if (uids && uids.length) {
        for await (const msg of client.fetch(`${lastUid + 1}:*`, { uid: true, source: true })) {
          if (msg.uid <= lastUid) continue;
          maxUid = Math.max(maxUid, msg.uid);
          const raw = msg.source?.toString('utf8') ?? '';
          const parsed = parseLeadEmail(raw);
          const isWorkIndia = /workindia/i.test(raw);
          if (parsed) {
            const res = await ingestLead(tenantId, {
              platform: isWorkIndia ? 'workindia' : 'email', name: parsed.name, phone: parsed.phone,
              email: parsed.email, message: parsed.message, provider: 'email', externalId: `${cfg.user}:${msg.uid}`,
            }, null, isWorkIndia ? 'workindia_email' : 'imap');
            if (!res.duplicate) created++;
          } else {
            // manual review queue — never silently dropped
            const { notificationsRepo } = await import('../repositories/platform.js');
            await notificationsRepo.create({ tenantId, userId: null, kind: 'email.review_needed', title: 'Email needs manual review', body: `UID ${msg.uid}: could not parse contact details. Check the leads mailbox.` });
          }
        }
      }
    } finally { lock.release(); }
    await client.logout();
    await integrationsRepo.markSync(tenantId, 'email', null, { lastUid: maxUid });
    return created;
  } catch (e) {
    await integrationsRepo.markSync(tenantId, 'email', (e as Error).message);
    throw e;
  }
}

export function parseLeadEmail(raw: string): { name: string; phone: string | null; email: string | null; message: string } | null {
  const body = raw.split(/\r?\n\r?\n/).slice(1).join('\n').replace(/<[^>]+>/g, ' ').replace(/=\r?\n/g, '').slice(0, 4000);
  const text = body || raw;
  const phoneMatch = text.match(/(?:\+91[\s-]?|91[\s-]?|0)?[6-9]\d{9}\b/) ?? text.match(/\+\d{10,15}\b/);
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const nameMatch = text.match(/(?:name|candidate name|contact)\s*[:\-]\s*([A-Za-z .]{2,60})/i);
  if (!phoneMatch && !emailMatch) return null;
  return {
    name: nameMatch?.[1]?.trim() ?? 'Email lead',
    phone: phoneMatch?.[0] ?? null,
    email: emailMatch?.[0] ?? null,
    message: text.trim().slice(0, 1000),
  };
}
