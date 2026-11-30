import bcrypt from 'bcryptjs';
import { logger } from './logger.js';

// Plan ADR: argon2id preferred; bcryptjs fallback when native module unavailable on host.
let argon2: typeof import('argon2') | null = null;
let initialized = false;

async function init(): Promise<void> {
  if (initialized) return;
  initialized = true;
  try {
    argon2 = await import('argon2');
    // verify it actually works (native binary may be missing on shared hosting)
    await argon2.hash('probe', { type: argon2.argon2id });
    logger.info('password hasher: argon2id');
  } catch {
    argon2 = null;
    logger.warn('password hasher: argon2 unavailable, falling back to bcryptjs (cost 12)');
  }
}

export async function hashPassword(plain: string): Promise<string> {
  await init();
  if (argon2) {
    return argon2.hash(plain, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  }
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  await init();
  try {
    if (hash.startsWith('$argon2')) {
      if (!argon2) return false;
      return argon2.verify(hash, plain);
    }
    return bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}
