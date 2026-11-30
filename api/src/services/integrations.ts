import { randomToken } from '../lib/crypto.js';
import { encryptSecret, decryptSecret } from '../lib/crypto.js';
import { config } from '../config.js';
import { Errors } from '../lib/errors.js';
import { integrationsRepo, consentRepo, auditRepo } from '../repositories/platform.js';
import type { ConnectIntegrationInput, IntegrationDTO, IntegrationProvider } from '@obcrm/shared';
import { toIso } from '../db.js';

export const PROVIDER_INFO: Record<IntegrationProvider, { label: string; description: string; permissions: string[]; fields: { key: string; label: string; secret?: boolean; placeholder?: string }[] }> = {
  website: {
    label: 'Website Capture', description: 'Capture leads from your website forms via a secure API key, JavaScript snippet or WordPress shortcode.',
    permissions: ['Create leads in your CRM from your own website forms'],
    fields: [],
  },
  meta: {
    label: 'Meta Lead Ads (Facebook & Instagram)', description: 'Receive Lead Ads submissions in real time through a signed webhook. Requires a Meta app with leads_retrieval approval.',
    permissions: ['Read your Page lead form submissions', 'Receive leadgen webhook events'],
    fields: [
      { key: 'pageId', label: 'Facebook Page ID', placeholder: 'e.g. 1234567890' },
      { key: 'pageAccessToken', label: 'Page Access Token', secret: true },
    ],
  },
  whatsapp: {
    label: 'WhatsApp Cloud API', description: 'Inbound WhatsApp messages become leads (phone = WhatsApp ID). Requires your WhatsApp Business Account.',
    permissions: ['Receive inbound message webhooks', 'Read sender phone number and message text'],
    fields: [
      { key: 'phoneNumberId', label: 'WhatsApp Phone Number ID', placeholder: 'from Meta developer console' },
      { key: 'accessToken', label: 'Cloud API Access Token', secret: true },
    ],
  },
  indiamart: {
    label: 'IndiaMART', description: 'Push API preferred (real-time). Fallback: Pull API every 5–15 minutes using your CRM key (≥5-min spacing, ≤7-day window per call).',
    permissions: ['Read your IndiaMART buy leads via CRM API'],
    fields: [{ key: 'crmKey', label: 'IndiaMART CRM Key', secret: true, placeholder: 'from Lead Manager → CRM API' }],
  },
  google_sheet: {
    label: 'Google Sheet', description: 'Import new rows from a Google Sheet every 5 minutes. Share the sheet with your service account email.',
    permissions: ['Read the connected spreadsheet (read-only)'],
    fields: [
      { key: 'spreadsheetId', label: 'Spreadsheet ID', placeholder: 'from the sheet URL' },
      { key: 'sheetName', label: 'Sheet tab name', placeholder: 'Sheet1' },
      { key: 'serviceAccountJson', label: 'Service Account JSON', secret: true, placeholder: 'paste the full JSON key' },
    ],
  },
  email: {
    label: 'Email (IMAP)', description: 'Poll a leads mailbox every few minutes; parse name, phone and message. WorkIndia alert emails are parsed here too.',
    permissions: ['Read messages in the connected mailbox (read-only)'],
    fields: [
      { key: 'host', label: 'IMAP host', placeholder: 'imap.yourdomain.com' },
      { key: 'port', label: 'IMAP port', placeholder: '993' },
      { key: 'user', label: 'Mailbox username' },
      { key: 'password', label: 'Mailbox password / app password', secret: true },
    ],
  },
};

const SECRET_FIELDS = new Set(['pageAccessToken', 'accessToken', 'crmKey', 'serviceAccountJson', 'password']);

export async function listIntegrations(tenantId: number): Promise<IntegrationDTO[]> {
  const rows = await integrationsRepo.forTenant(tenantId);
  const map = new Map(rows.map((r) => [r.provider, r]));
  return (Object.keys(PROVIDER_INFO) as IntegrationProvider[]).map((provider) => {
    const r = map.get(provider);
    const cfg = r?.config ? (typeof r.config === 'string' ? JSON.parse(r.config) : r.config) : {};
    // never expose secrets
    const safeConfig: Record<string, string> = {};
    for (const [k, v] of Object.entries(cfg)) if (!SECRET_FIELDS.has(k)) safeConfig[k] = String(v);
    if (r?.secrets_encrypted) safeConfig.hasSecrets = 'true';
    return {
      id: r ? String(r.id) : provider, provider,
      status: r?.status ?? 'disconnected',
      lastSyncAt: toIso(r?.last_sync_at), lastError: r?.last_error ?? null,
      authorizedBy: r?.authorized_by ?? null, connectedAt: toIso(r?.connected_at),
      config: safeConfig,
    };
  });
}

export async function connectIntegration(tenantId: number, input: ConnectIntegrationInput, actorId: number, ip?: string, ua?: string): Promise<{ captureKey?: string }> {
  const info = PROVIDER_INFO[input.provider];
  const consentId = await consentRepo.create(tenantId, `integration.${input.provider}`, input.authorizedBy, ip, ua);
  const publicConfig: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  for (const f of info.fields) {
    const v = input.config[f.key]?.trim();
    if (!v) continue;
    if (SECRET_FIELDS.has(f.key)) secrets[f.key] = v;
    else publicConfig[f.key] = v;
  }
  let captureKey: string | undefined;
  if (input.provider === 'website') {
    const existing = await integrationsRepo.byProvider(tenantId, 'website');
    const existingCfg = existing?.config ? (typeof existing.config === 'string' ? JSON.parse(existing.config) : existing.config) : {};
    const key: string = existingCfg.captureKey ?? `obk_${randomToken(24)}`;
    captureKey = key;
    publicConfig.captureKey = key;
  }
  await integrationsRepo.upsert(tenantId, input.provider, {
    config: publicConfig,
    secretsEncrypted: Object.keys(secrets).length ? encryptSecret(JSON.stringify(secrets)) : null,
    keyVersion: config().TOKEN_ENC_KEY_VERSION,
    status: 'connected', consentId, authorizedBy: input.authorizedBy,
  });
  await auditRepo.write({ actorId, tenantId, action: 'integration.connect', entity: 'integration', entityId: input.provider, after: { authorizedBy: input.authorizedBy, fields: Object.keys(input.config) }, ip });
  return { captureKey };
}

export async function disconnectIntegration(tenantId: number, provider: IntegrationProvider, actorId: number, ip?: string): Promise<void> {
  const row = await integrationsRepo.byProvider(tenantId, provider);
  if (!row) throw Errors.notFound('Integration not connected');
  await integrationsRepo.disconnect(tenantId, row.id);
  if (row.consent_id) await consentRepo.revoke(row.consent_id);
  await auditRepo.write({ actorId, tenantId, action: 'integration.disconnect', entity: 'integration', entityId: provider, ip });
}

export function getIntegrationSecrets(row: { secrets_encrypted: string | null }): Record<string, string> {
  if (!row.secrets_encrypted) return {};
  try { return JSON.parse(decryptSecret(row.secrets_encrypted)); } catch { return {}; }
}
