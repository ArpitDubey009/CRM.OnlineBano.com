import type { Request, Response, NextFunction } from 'express';
import { Errors } from './errors.js';

interface Bucket { tokens: number; updatedAt: number }
const buckets = new Map<string, Bucket>();

// periodic cleanup
setInterval(() => {
  const cutoff = Date.now() - 10 * 60_000;
  for (const [k, b] of buckets) if (b.updatedAt < cutoff) buckets.delete(k);
}, 60_000).unref();

/** Token-bucket rate limiter (in-process; single-instance deployment per plan A1). */
export function rateLimit(opts: { bucket: string; perMinute: number; keyFn?: (req: Request) => string }) {
  const capacity = opts.perMinute;
  const refillPerMs = opts.perMinute / 60_000;
  return (req: Request, _res: Response, next: NextFunction): void => {
    const key = opts.bucket + ':' + (opts.keyFn ? opts.keyFn(req) : req.ip ?? 'unknown');
    const now = Date.now();
    let b = buckets.get(key);
    if (!b) { b = { tokens: capacity, updatedAt: now }; buckets.set(key, b); }
    b.tokens = Math.min(capacity, b.tokens + (now - b.updatedAt) * refillPerMs);
    b.updatedAt = now;
    if (b.tokens < 1) {
      const retry = Math.ceil((1 - b.tokens) / refillPerMs / 1000);
      next(Errors.rateLimited(retry));
      return;
    }
    b.tokens -= 1;
    next();
  };
}
