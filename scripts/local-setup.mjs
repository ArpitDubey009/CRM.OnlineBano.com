#!/usr/bin/env node
/* OnlineBanoCRM — one-shot local setup.
   Creates api/.env (fresh random secrets) → waits for MariaDB/MySQL → migrates → seeds demo data → builds.
   Usage: npm run local:setup   (or `npm run local` to setup + start) */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, 'api', '.env');
const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit' });
const log = (m) => console.log(`\n\x1b[36m▶ ${m}\x1b[0m`);

// 1 ── .env with fresh secrets (never overwrite an existing one)
log('Checking api/.env');
if (!existsSync(envPath)) {
  const tpl = readFileSync(path.join(root, 'api', '.env.example'), 'utf8');
  const env = tpl
    .replace(/^DB_PASS=.*$/m, 'DB_PASS=obcrm_dev_pass')
    .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomBytes(32).toString('hex')}`)
    .replace(/^TOKEN_ENC_KEY=.*$/m, `TOKEN_ENC_KEY=${randomBytes(32).toString('hex')}`)
    .replace(/^CRON_NET_SECRET=.*$/m, `CRON_NET_SECRET=${randomBytes(16).toString('hex')}`)
    .replace(/^META_APP_SECRET=.*$/m, 'META_APP_SECRET=local-demo-meta-secret');
  writeFileSync(envPath, env);
  console.log('  created api/.env with fresh random secrets');
} else {
  console.log('  api/.env already exists — keeping it');
}

const env = Object.fromEntries(
  readFileSync(envPath, 'utf8').split('\n')
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
);

// 2 ── wait for the database (docker compose up -d may still be initializing)
log(`Waiting for database at ${env.DB_HOST || '127.0.0.1'}:${env.DB_PORT || 3306}`);
let conn;
for (let i = 1; i <= 30; i++) {
  try {
    conn = await mysql.createConnection({
      host: env.DB_HOST || '127.0.0.1',
      port: Number(env.DB_PORT || 3306),
      user: env.DB_USER || 'obcrm',
      password: env.DB_PASS || 'obcrm_dev_pass',
      database: env.DB_NAME || 'onlinebanocrm',
      connectTimeout: 3000,
    });
    break;
  } catch {
    if (i === 30) {
      console.error('\n✗ Could not reach the database after 60s.');
      console.error('  Start it with:  docker compose up -d');
      console.error('  (or install MariaDB/MySQL yourself and create the DB/user — see LOCAL_PREVIEW.md)');
      process.exit(1);
    }
    process.stdout.write(`  attempt ${i}/30…\r`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}
await conn.end();
console.log('  database is up ✓');

// 3 ── migrate + seed (both idempotent)
log('Applying migrations');
run('npm run migrate');
log('Seeding demo data (skips if already seeded)');
run('npm run seed');

// 4 ── build shared → api → web
log('Building shared + api + web');
run('npm run build');

console.log(`
\x1b[32m✓ Local setup complete.\x1b[0m

  Start the app:   npm start
  Then open:       \x1b[1mhttp://localhost:4000\x1b[0m

  Demo logins
  ─────────────────────────────────────────────
  SuperAdmin   superadmin / SuperAdmin@123
  Admin        admin      / Admin@12345   (Sharma Electronics)
  Admin        admin2     / Admin@12345   (Verma Interiors — expiry alert demo)
  Employee     priya      / Employee@123  (also: rahul, amit, neha_e)
`);
