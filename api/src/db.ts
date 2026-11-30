import knexFactory, { type Knex } from 'knex';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';

let db: Knex | null = null;

export function getDb(): Knex {
  if (!db) {
    const c = config();
    db = knexFactory({
      client: 'mysql2',
      connection: {
        host: c.DB_HOST, port: c.DB_PORT, database: c.DB_NAME,
        user: c.DB_USER, password: c.DB_PASS,
        timezone: 'Z',
        charset: 'utf8mb4',
        multipleStatements: false,
      },
      pool: { min: 0, max: 8, idleTimeoutMillis: 30_000 },
      migrations: { directory: fileURLToPath(new URL('../migrations', import.meta.url)), loadExtensions: ['.mjs'] },
    });
  }
  return db;
}

export async function closeDb(): Promise<void> {
  if (db) { await db.destroy(); db = null; }
}

/** UTC now as DB-compatible string. */
export function utcNow(): string {
  return new Date().toISOString().slice(0, 23).replace('T', ' ');
}

export function toIso(v: Date | string | null | undefined): string | null {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString();
  return new Date(v.includes('T') ? v : v.replace(' ', 'T') + 'Z').toISOString();
}
