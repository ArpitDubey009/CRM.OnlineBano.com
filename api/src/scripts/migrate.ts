import { getDb, closeDb } from '../db.js';
import { logger } from '../lib/logger.js';

const db = getDb();
const [batch, migrations] = await db.migrate.latest();
logger.info({ batch, migrations }, 'migrations applied');
await closeDb();
