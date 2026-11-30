import { config } from './config.js';
import { buildApp } from './app.js';
import { getDb, closeDb } from './db.js';
import { logger } from './lib/logger.js';
import { startWorker, stopWorker } from './workers/queue.js';
import { startScheduler, stopScheduler, runExpiryAlerts } from './workers/scheduler.js';

const c = config();
const app = buildApp();

// boot: verify DB + migrations are current
try {
  await getDb().raw('SELECT 1');
  const pending = await getDb().migrate.list();
  if (pending[1]?.length) {
    logger.warn({ pending: pending[1] }, 'pending migrations — applying');
    await getDb().migrate.latest();
  }
} catch (e) {
  logger.fatal({ err: e }, 'database unavailable at boot');
  process.exit(1);
}

if (c.WORKERS_ENABLED) {
  startWorker();
  startScheduler();
  // run expiry alerts once at boot so alerts are fresh after deploys
  runExpiryAlerts().then((n) => { if (n) logger.info({ alerts: n }, 'boot expiry alerts'); }).catch(() => undefined);
}

const server = app.listen(c.PORT, '0.0.0.0', () => {
  logger.info({ port: c.PORT, env: c.NODE_ENV }, 'OnlineBanoCRM API listening');
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'graceful shutdown');
  stopWorker(); stopScheduler();
  server.close(async () => { await closeDb(); process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
