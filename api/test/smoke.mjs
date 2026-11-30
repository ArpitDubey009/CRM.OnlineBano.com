#!/usr/bin/env node
/* Live smoke test against the running API — proves the plan's critical behaviors. */
import { createHmac, randomUUID } from 'node:crypto';

const BASE = 'http://localhost:4000';
let passed = 0, failed = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { passed++; console.log(`  ✅ ${name}`); }
  else { failed++; console.log(`  ❌ ${name} ${extra}`); }
};

function jar() {
  const cookies = new Map();
  return {
    header: () => [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '),
    absorb: (resp) => {
      const set = resp.headers.getSetCookie?.() ?? [];
      for (const c of set) {
        const [pair] = c.split(';');
        const idx = pair.indexOf('=');
        cookies.set(pair.slice(0, idx), pair.slice(idx + 1));
      }
    },
  };
}

async function req(path, { method = 'GET', body, j, headers = {}, raw } = {}) {
  const h = { 'X-Requested-With': 'XMLHttpRequest', ...headers };
  if (j) h['Cookie'] = j.header();
  if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
  const resp = await fetch(BASE + path, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  if (j) j.absorb(resp);
  const text = await resp.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: resp.status, data };
}

async function login(username, password) {
  const j = jar();
  // production login limiter is 10/min per IP — respect 429 Retry-After
  for (let attempt = 0; ; attempt++) {
    const r = await req('/api/v1/auth/login', { method: 'POST', body: { username, password }, j });
    if (r.status === 429 && attempt < 3) {
      const wait = Number(r.data?.error?.message?.match(/Retry in (\d+)s/)?.[1] ?? 10) + 1;
      console.log(`  ⏳ rate-limited, waiting ${wait}s…`);
      await new Promise((res) => setTimeout(res, wait * 1000));
      continue;
    }
    if (r.status !== 200) throw new Error(`login ${username} failed: ${JSON.stringify(r.data)}`);
    return { j, user: r.data.user };
  }
}

console.log('\n── OnlineBanoCRM live smoke test ──\n');

// 1. Health
const health = await req('/health');
ok('health endpoint', health.status === 200 && health.data.ok);
const ready = await req('/ready');
ok('readiness (DB up)', ready.status === 200 && ready.data.db === 'up');

// 2. Logins for all roles
const sa = await login('superadmin', 'SuperAdmin@123');
const admin1 = await login('admin', 'Admin@12345');
const admin2 = await login('admin2', 'Admin@12345');
const priya = await login('priya', 'Employee@123');
const rahul = await login('rahul', 'Employee@123');
ok('login: superadmin/admin/employee', sa.user.role === 'superadmin' && admin1.user.role === 'admin' && priya.user.role === 'employee');

// 3. Wrong password rejected; CSRF header required
const bad = await req('/api/v1/auth/login', { method: 'POST', body: { username: 'admin', password: 'WrongPass123' } });
ok('wrong password → 401', bad.status === 401);
const noCsrf = await fetch(BASE + '/api/v1/leads', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin1.j.header() }, body: '{}' });
ok('mutation without CSRF header → 403', noCsrf.status === 403);

// 4. Tenant isolation: admin2 must not see tenant1 leads
const t1Leads = await req('/api/v1/leads?limit=5', { j: admin1.j });
const t2Leads = await req('/api/v1/leads?limit=5', { j: admin2.j });
ok('tenant1 has leads', t1Leads.data.total > 100);
ok('tenant2 has leads', t2Leads.data.total > 50);
const foreignId = t1Leads.data.items[0].id;
const cross = await req(`/api/v1/leads/${foreignId}`, { j: admin2.j });
ok('cross-tenant lead read → 404', cross.status === 404, `(got ${cross.status})`);
const crossClaim = await req(`/api/v1/leads/${foreignId}/claim`, { method: 'POST', body: {}, j: admin2.j });
ok('cross-tenant claim → 404', crossClaim.status === 404);
const empAdmin = await req('/api/v1/admin/tenants', { j: admin1.j });
ok('admin cannot access SuperAdmin routes → 403', empAdmin.status === 403);
const saTenant = await req('/api/v1/leads', { j: sa.j });
ok('superadmin blocked from tenant routes → 403', saTenant.status === 403);

// 5. Atomic claim race: priya vs rahul on the same unclaimed lead
const unclaimed = await req('/api/v1/leads?owner=unclaimed&limit=1', { j: admin1.j });
const raceId = unclaimed.data.items[0]?.id;
if (raceId) {
  const [r1, r2] = await Promise.all([
    req(`/api/v1/leads/${raceId}/claim`, { method: 'POST', body: {}, j: priya.j }),
    req(`/api/v1/leads/${raceId}/claim`, { method: 'POST', body: {}, j: rahul.j }),
  ]);
  const wins = [r1, r2].filter((r) => r.status === 200).length;
  const conflicts = [r1, r2].filter((r) => r.status === 409 && r.data.error?.code === 'LEAD_ALREADY_CLAIMED').length;
  ok('claim race: exactly one winner', wins === 1 && conflicts === 1, `(wins=${wins}, conflicts=${conflicts})`);
  // non-owner cannot remark
  const loser = r1.status === 409 ? priya : rahul;
  const remarkDenied = await req(`/api/v1/leads/${raceId}/remarks`, { method: 'POST', body: { body: 'not mine' }, j: loser.j });
  ok('non-owner remark → 403', remarkDenied.status === 403);
  const winner = r1.status === 200 ? priya : rahul;
  const remarkOk = await req(`/api/v1/leads/${raceId}/remarks`, { method: 'POST', body: { body: 'Called, interested' }, j: winner.j });
  ok('owner remark → 201', remarkOk.status === 201);
  const conv = await req(`/api/v1/leads/${raceId}/status`, { method: 'PATCH', body: { status: 'converted' }, j: winner.j });
  ok('owner sets Converted', conv.status === 200);
} else { ok('claim race: found unclaimed lead', false); }

// 6. Employee limit (tenant1 already has 2)
const third = await req('/api/v1/employees', { method: 'POST', body: { name: 'Third Person', username: `third_${Date.now()}`, password: 'Passw0rd123', confirmPassword: 'Passw0rd123' }, j: admin1.j });
ok('third employee rejected → 409 EMPLOYEE_LIMIT', third.status === 409 && third.data.error?.code === 'EMPLOYEE_LIMIT');

// 7. Website capture + dedupe + idempotency
const tenants = await req('/api/v1/admin/tenants', { j: sa.j });
ok('superadmin lists tenants', tenants.status === 200 && tenants.data.items.length >= 2);
// get capture key via admin1 integrations
const integ = await req('/api/v1/integrations', { j: admin1.j });
const website = integ.data.items.find((i) => i.provider === 'website');
const captureKey = website?.config?.captureKey;
ok('website integration connected with capture key', !!captureKey);
const uniqPhone = `9${String(Date.now()).slice(-9)}`;
const cap1 = await req(`/api/v1/public/capture/${captureKey}`, { method: 'POST', body: { name: 'Smoke Test Lead', phone: uniqPhone, message: 'first submission' } });
ok('capture creates lead → 201', cap1.status === 201 && cap1.data.leadId, JSON.stringify(cap1.data));
const cap2 = await req(`/api/v1/public/capture/${captureKey}`, { method: 'POST', body: { name: 'Smoke Test Lead Again', phone: `+91 ${uniqPhone.slice(0,5)} ${uniqPhone.slice(5)}`, message: 'second submission, same phone normalized' } });
ok('duplicate phone (different format) → duplicate=true', cap2.status === 200 && cap2.data.duplicate === true && cap2.data.leadId === cap1.data.leadId);
const idemKey = randomUUID();
const cap3 = await req(`/api/v1/public/capture/${captureKey}`, { method: 'POST', body: { name: 'Idempotent Lead', email: `idem.${idemKey}@test.in` }, headers: { 'Idempotency-Key': idemKey } });
const cap4 = await req(`/api/v1/public/capture/${captureKey}`, { method: 'POST', body: { name: 'Idempotent Lead', email: `idem.${idemKey}@test.in` }, headers: { 'Idempotency-Key': idemKey } });
ok('idempotency key replay → duplicate, no new lead', cap3.status === 201 && cap4.data.duplicate === true);
const honeypot = await req(`/api/v1/public/capture/${captureKey}`, { method: 'POST', body: { name: 'Bot Lead', phone: '9999999999', website_hp: 'spam' } });
ok('honeypot filled → silently accepted, no lead', honeypot.status === 200 && !honeypot.data.leadId);
// duplicate hit visible on the lead
const dupDetail = await req(`/api/v1/leads/${cap1.data.leadId}`, { j: admin1.j });
ok('duplicate-hit logged on lead', dupDetail.data.duplicateCount >= 1 && dupDetail.data.duplicateHits.length >= 1);

// 8. Meta webhook: signature verification + async processing + replay idempotency
const metaSecret = 'demo-meta-app-secret';
const leadgenId = `smoke_${Date.now()}`;
const metaPayload = JSON.stringify({ object: 'page', tenant_id: 1, demo_lead: { name: 'Meta Smoke Lead', phone: `98${String(Date.now()).slice(-8)}`, email: `meta.${leadgenId}@test.in`, message: 'From FB ad', platform: 'facebook' }, event_id: leadgenId });
const sig = 'sha256=' + createHmac('sha256', metaSecret).update(metaPayload).digest('hex');
const metaOk = await fetch(BASE + '/api/v1/public/webhooks/meta', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig }, body: metaPayload });
ok('signed Meta webhook accepted → 200', metaOk.status === 200);
const metaBad = await fetch(BASE + '/api/v1/public/webhooks/meta', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + '0'.repeat(64) }, body: metaPayload });
ok('tampered signature rejected → 401', metaBad.status === 401);
const metaReplay = await fetch(BASE + '/api/v1/public/webhooks/meta', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig }, body: metaPayload });
ok('webhook replay accepted (idempotent inbox)', metaReplay.status === 200);
// wait for worker (5s tick) then verify exactly one lead
await new Promise((r) => setTimeout(r, 7000));
const metaLeads = await req(`/api/v1/leads?q=${encodeURIComponent('meta.' + leadgenId + '@test.in')}`, { j: admin1.j });
ok('Meta event processed → exactly 1 lead after replay', metaLeads.data.total === 1, `(got ${metaLeads.data.total})`);

// 9. WhatsApp webhook
const waPayload = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: 'waba1', changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'pn1' }, contacts: [{ wa_id: '919812345678', profile: { name: 'WA Smoke Lead' } }], messages: [{ id: `wamid.smoke${Date.now()}`, from: '919812345678', type: 'text', text: { body: 'Hi, I want a quote' } }] } }] }] });
const waSig = 'sha256=' + createHmac('sha256', metaSecret).update(waPayload).digest('hex');
// connect whatsapp integration for tenant1 first (so phoneNumberId maps)
await req('/api/v1/integrations/connect', { method: 'POST', body: { provider: 'whatsapp', consent: true, authorizedBy: 'Rajesh Sharma', config: { phoneNumberId: 'pn1', accessToken: 'demo-token' } }, j: admin1.j });
const waResp = await fetch(BASE + '/api/v1/public/webhooks/whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': waSig }, body: waPayload });
ok('signed WhatsApp webhook accepted', waResp.status === 200);
await new Promise((r) => setTimeout(r, 7000));
const waLeads = await req('/api/v1/leads?platform=whatsapp&q=WA%20Smoke', { j: admin1.j });
ok('WhatsApp message became a lead', waLeads.data.total >= 1, `(got ${waLeads.data.total})`);

// 10. Refresh rotation + reuse detection
const j2 = jar();
await req('/api/v1/auth/login', { method: 'POST', body: { username: 'admin2', password: 'Admin@12345' }, j: j2 });
const refreshCookie = j2.header().split('; ').find((c) => c.startsWith('ob_refresh='));
const rot1 = await req('/api/v1/auth/refresh', { method: 'POST', body: {}, j: j2 });
ok('refresh rotates → 200', rot1.status === 200);
// replay the OLD refresh token (reuse) → must fail and revoke family
const reuse = await fetch(BASE + '/api/v1/auth/refresh', { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest', Cookie: refreshCookie, 'Content-Type': 'application/json' }, body: '{}' });
ok('refresh reuse detected → 401 + family revoked', reuse.status === 401);
const afterReuse = await req('/api/v1/auth/refresh', { method: 'POST', body: {}, j: j2 });
ok('new token also revoked after reuse', afterReuse.status === 401);

// 11. Employee single-session: second login kills first
const pj1 = jar();
await req('/api/v1/auth/login', { method: 'POST', body: { username: 'priya', password: 'Employee@123' }, j: pj1 });
const pj2 = jar();
await req('/api/v1/auth/login', { method: 'POST', body: { username: 'priya', password: 'Employee@123' }, j: pj2 });
const oldSession = await req('/api/v1/leads?limit=1', { j: pj1 });
ok('employee second login kills first session → 401', oldSession.status === 401);
const newSession = await req('/api/v1/leads?limit=1', { j: pj2 });
ok('employee newest session works', newSession.status === 200);

// 12. Admin reset of employee password ends sessions
const reset = await req(`/api/v1/employees/${priya.user.id}/reset-password`, { method: 'POST', body: { password: 'NewPass@456' }, j: admin1.j });
ok('admin resets employee password', reset.status === 200);
const killed = await req('/api/v1/leads?limit=1', { j: pj2 });
ok('reset ended employee sessions → 401', killed.status === 401);
const relogin = await req('/api/v1/auth/login', { method: 'POST', body: { username: 'priya', password: 'NewPass@456' }, j: jar() });
ok('employee logs in with new password', relogin.status === 200);
// restore original password for the demo
await req(`/api/v1/employees/${priya.user.id}/reset-password`, { method: 'POST', body: { password: 'Employee@123' }, j: admin1.j });

// 13. Suspension blocks tenant access immediately (fresh login — earlier reuse test revoked admin2 sessions)
const admin2fresh = await login('admin2', 'Admin@12345');
const t2 = tenants.data.items.find((t) => t.name === 'Verma Interiors');
await req(`/api/v1/admin/tenants/${t2.id}/suspend`, { method: 'POST', body: {}, j: sa.j });
const suspended = await req('/api/v1/leads?limit=1', { j: admin2fresh.j });
ok('suspension kills existing sessions immediately → 401', suspended.status === 401, `(got ${suspended.status})`);
let suspendedLogin;
for (let a = 0; ; a++) {
  suspendedLogin = await req('/api/v1/auth/login', { method: 'POST', body: { username: 'admin2', password: 'Admin@12345' }, j: jar() });
  if (suspendedLogin.status === 429 && a < 3) { await new Promise((r) => setTimeout(r, 12000)); continue; }
  break;
}
ok('suspended tenant cannot log in → 403 TENANT_SUSPENDED', suspendedLogin.status === 403 && suspendedLogin.data.error?.code === 'TENANT_SUSPENDED');
await req(`/api/v1/admin/tenants/${t2.id}/reactivate`, { method: 'POST', body: {}, j: sa.j });
const admin2b = await login('admin2', 'Admin@12345');
const reactivated = await req('/api/v1/leads?limit=1', { j: admin2b.j });
ok('reactivated tenant works again', reactivated.status === 200);

// 14. Expiry alerts present (tenant2 expires in 2 days)
const notifs = await req('/api/v1/notifications', { j: admin2b.j });
ok('T-3 expiry notification delivered to Admin', notifs.data.items.some((n) => n.kind === 'subscription.expiring'));
const saNotifs = await req('/api/v1/auth/me', { j: sa.j });
ok('superadmin me works', saNotifs.status === 200);

// 15. Dashboard aggregates match
const dash = await req('/api/v1/dashboard/summary?from=2020-01-01&to=2030-01-01', { j: admin1.j });
ok('dashboard summary returns platform cards', dash.status === 200 && dash.data.platforms.length > 3);
ok('dashboard totals consistent', dash.data.totalLeads === dash.data.converted + dash.data.notConverted + dash.data.open, JSON.stringify({ t: dash.data.totalLeads, c: dash.data.converted, n: dash.data.notConverted, o: dash.data.open }));

// 16. CSV export guard + affiliate flow
const exportResp = await fetch(BASE + '/api/v1/leads/export', { headers: { Cookie: admin1.j.header(), 'X-Requested-With': 'XMLHttpRequest' } });
ok('CSV export works', exportResp.status === 200 && (exportResp.headers.get('content-type') ?? '').includes('text/csv'));
const aff = await req('/api/v1/affiliates', { method: 'POST', body: { contactName: 'Smoke Affiliate', email: `aff.${Date.now()}@test.in`, phone: '9876543210' }, j: admin1.j });
ok('affiliate application submitted', aff.status === 201);
const affList = await req('/api/v1/admin/affiliates', { j: sa.j });
const newAff = affList.data.items.find((a) => a.contactName === 'Smoke Affiliate');
const approve = await req(`/api/v1/admin/affiliates/${newAff.id}/approve`, { method: 'POST', body: {}, j: sa.j });
ok('superadmin approves affiliate ✓', approve.status === 200);

// 17. Audit trail recorded
const audit = await req('/api/v1/admin/audit?limit=200', { j: sa.j });
const actions = new Set(audit.data.items.map((a) => a.action));
ok('audit covers sensitive actions', ['auth.login', 'lead.claim', 'tenant.suspend', 'affiliate.approve', 'employee.reset_password'].every((a) => actions.has(a)), [...actions].join(','));

// 18. SPA served
const spa = await fetch(BASE + '/app/leads');
const spaText = await spa.text();
ok('SPA fallback serves index.html', spa.status === 200 && spaText.includes('<div id="root">'));
const api404 = await req('/api/definitely-unknown');
ok('unknown API path → JSON 404 (not SPA)', api404.status === 404 && api404.data.error);

console.log(`\n── Result: ${passed} passed, ${failed} failed ──\n`);
process.exit(failed ? 1 : 0);
