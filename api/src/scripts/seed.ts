/* Demo seed — three roles, two tenants, realistic leads across platforms.
   Idempotent: skips if superadmin already exists. */
import { getDb, closeDb } from '../db.js';
import { hashPassword } from '../lib/passwords.js';
import { usersRepo } from '../repositories/users.js';
import { tenantsRepo, subscriptionsRepo } from '../repositories/tenants.js';
import { ingestLead } from '../services/leads.js';
import { statsRepo, integrationsRepo, consentRepo } from '../repositories/platform.js';
import { encryptSecret } from '../lib/crypto.js';
import { randomToken } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import { normalizePhone, normalizeEmail, PLATFORMS, type Platform } from '@obcrm/shared';

const db = getDb();
const existing = await usersRepo.byUsername('superadmin');
if (existing) {
  logger.info('seed skipped — superadmin already exists');
  await closeDb();
  process.exit(0);
}

const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Krishna', 'Ishaan', 'Rudra', 'Ananya', 'Diya', 'Aadhya', 'Saanvi', 'Pari', 'Anika', 'Navya', 'Myra', 'Sara', 'Aarohi', 'Rohan', 'Kabir', 'Anil', 'Suresh', 'Mahesh', 'Priya', 'Neha', 'Pooja', 'Ritu', 'Kiran'];
const LAST = ['Sharma', 'Verma', 'Patel', 'Singh', 'Kumar', 'Gupta', 'Reddy', 'Nair', 'Iyer', 'Joshi', 'Mehta', 'Shah', 'Desai', 'Kulkarni', 'Chauhan', 'Mishra', 'Pandey', 'Rao', 'Das', 'Bose'];
const MESSAGES = [
  'Looking for a quote for bulk order', 'Need pricing details for your services',
  'Interested in a demo this week', 'Please call back after 6 PM',
  'Requirement for office setup — 25 units', 'Saw your ad, want more information',
  'Comparing vendors, share best price', 'Urgent requirement, contact ASAP',
  'Need catalogue and price list', 'Following up on my earlier enquiry',
];

function pick<T>(arr: readonly T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }
function phone(): string { return `+91${pick(['98', '99', '97', '96', '95', '91', '88', '87', '70', '80'])}${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`; }

async function seedTenant(name: string, adminUser: string, adminName: string, plan: '1m' | '6m' | '1y' | 'never', employees: [string, string][], leadCount: number, expiryOverride?: Date) {
  const tenant = await tenantsRepo.create(name, 1);
  const admin = await usersRepo.create({ tenantId: tenant.id, role: 'admin', username: adminUser, name: adminName, passwordHash: await hashPassword('Admin@12345') });
  await subscriptionsRepo.create(tenant.id, plan);
  if (expiryOverride) {
    await db('subscriptions').where({ tenant_id: tenant.id }).update({ expires_at: expiryOverride.toISOString().slice(0, 23).replace('T', ' ') });
  }
  const empIds: number[] = [];
  for (const [username, empName] of employees) {
    const u = await usersRepo.create({ tenantId: tenant.id, role: 'employee', username, name: empName, passwordHash: await hashPassword('Employee@123') });
    empIds.push(u.id);
  }
  // website integration with capture key
  const captureKey = `obk_${randomToken(24)}`;
  const consentId = await consentRepo.create(tenant.id, 'integration.website', adminName, '127.0.0.1', 'seed');
  await integrationsRepo.upsert(tenant.id, 'website', {
    config: { captureKey }, secretsEncrypted: null, keyVersion: 1,
    status: 'connected', consentId, authorizedBy: adminName,
  });

  // leads spread over the last 30 days
  const usedPhones = new Set<string>();
  let created = 0;
  for (let i = 0; i < leadCount; i++) {
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    let p = phone();
    while (usedPhones.has(p)) p = phone();
    usedPhones.add(p);
    const platform = pick(PLATFORMS.filter((x) => x !== 'csv')) as Platform;
    const daysAgo = Math.floor(Math.random() * 30);
    const createdAt = new Date(Date.now() - daysAgo * 86400_000 - Math.floor(Math.random() * 86400_000));
    const email = Math.random() < 0.55 ? `${name.toLowerCase().replace(/[^a-z]+/g, '.')}${i}@example.com` : null;
    const result = await ingestLead(tenant.id, {
      platform, name, phone: p, email, message: pick(MESSAGES),
      provider: platform === 'website' ? 'website' : null,
      externalId: platform === 'website' ? `seed-${tenant.id}-${i}` : null,
    }, null, 'seed');
    // backdate + assign statuses for a realistic dashboard
    const roll = Math.random();
    let status = 'new'; let ownerId: number | null = null;
    if (roll < 0.35) { status = 'claimed'; ownerId = pick(empIds); }
    else if (roll < 0.5) { status = 'contacted'; ownerId = pick(empIds); }
    else if (roll < 0.68) { status = 'converted'; ownerId = pick(empIds); }
    else if (roll < 0.78) { status = 'not_converted'; ownerId = pick(empIds); }
    await db('leads').where({ id: result.leadId }).update({
      created_at: createdAt.toISOString().slice(0, 23).replace('T', ' '),
      updated_at: createdAt.toISOString().slice(0, 23).replace('T', ' '),
      status, owner_id: ownerId,
      claimed_at: ownerId ? createdAt.toISOString().slice(0, 23).replace('T', ' ') : null,
    });
    if (!result.duplicate) created++;
  }
  // a few deliberate duplicates to populate the duplicate-hit log
  const firstLeads = await db('leads').where({ tenant_id: tenant.id }).limit(5);
  for (const l of firstLeads) {
    await ingestLead(tenant.id, { platform: 'website', name: l.name, phone: l.phone_raw, email: l.email_raw, message: 'Submitted again via another channel' }, null, 'seed_duplicate');
  }
  await statsRepo.rebuild(tenant.id);
  logger.info({ tenant: name, leads: created, captureKey }, 'tenant seeded');
  return { tenant, admin, captureKey };
}

// SuperAdmin
await usersRepo.create({ tenantId: null, role: 'superadmin', username: 'superadmin', name: 'OnlineBano Owner', passwordHash: await hashPassword('SuperAdmin@123') });

// Tenant 1: healthy 1-year plan, 2 employees, 220 leads
const t1 = await seedTenant('Sharma Electronics', 'admin', 'Rajesh Sharma', '1y',
  [['priya', 'Priya Singh'], ['rahul', 'Rahul Verma']], 220);

// Tenant 2: 1-month plan expiring in 2 days (demonstrates T-3 alerts), 90 leads
const t2 = await seedTenant('Verma Interiors', 'admin2', 'Neha Verma', '1m',
  [['amit', 'Amit Patel'], ['neha_e', 'Neha Gupta']], 90, new Date(Date.now() + 2 * 86400_000));

console.log('\n=== DEMO ACCOUNTS ===');
console.log('SuperAdmin: superadmin / SuperAdmin@123');
console.log('Admin (Sharma Electronics): admin / Admin@12345');
console.log('Admin (Verma Interiors, expiring in 2 days): admin2 / Admin@12345');
console.log('Employees: priya / Employee@123, rahul / Employee@123 (tenant 1); amit, neha_e (tenant 2)');
console.log(`Website capture key (tenant 1): ${t1.captureKey}`);
console.log(`Website capture key (tenant 2): ${t2.captureKey}`);
await closeDb();
