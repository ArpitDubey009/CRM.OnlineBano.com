import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { jobsRepo, eventsRepo, notificationsRepo, integrationsRepo } from '../repositories/platform.js';
import { processMetaEvent, processWhatsAppEvent, processIndiaMartEvent, pollIndiaMart, pollGoogleSheet, pollImap } from '../ingestion/adapters.js';
import { logger } from '../lib/logger.js';
import { config } from '../config.js';

const WORKER_ID = `${hostname()}-${randomUUID().slice(0, 8)}`;
let running = false;
let timer: NodeJS.Timeout | null = null;

type Handler = (payload: Record<string, unknown>, tenantId: number | null) => Promise<void>;

const handlers: Record<string, Handler> = {
  'event.meta': async (p) => {
    const eventId = Number(p.eventId);
    await eventsRepo.markProcessing(eventId);
    try {
      await processMetaEvent(eventId);
      await eventsRepo.markDone(eventId, 'done');
    } catch (e) {
      await eventsRepo.markDone(eventId, 'dead', (e as Error).message);
      throw e;
    }
  },
  'event.whatsapp': async (p) => {
    const eventId = Number(p.eventId);
    await eventsRepo.markProcessing(eventId);
    try {
      await processWhatsAppEvent(eventId);
      await eventsRepo.markDone(eventId, 'done');
    } catch (e) {
      await eventsRepo.markDone(eventId, 'dead', (e as Error).message);
      throw e;
    }
  },
  'event.indiamart': async (p) => {
    const eventId = Number(p.eventId);
    await eventsRepo.markProcessing(eventId);
    try {
      await processIndiaMartEvent(eventId);
      await eventsRepo.markDone(eventId, 'done');
    } catch (e) {
      await eventsRepo.markDone(eventId, 'dead', (e as Error).message);
      throw e;
    }
  },
  'poll.indiamart': async (_p, tenantId) => { if (tenantId && config().FEATURE_INDIAMART) await pollIndiaMart(tenantId); },
  'poll.google_sheet': async (_p, tenantId) => { if (tenantId) await pollGoogleSheet(tenantId); },
  'poll.imap': async (_p, tenantId) => { if (tenantId && config().FEATURE_IMAP) await pollImap(tenantId); },
  'notify.dead_letter': async (p) => {
    await notificationsRepo.create({
      tenantId: null, userId: null, kind: 'integration.dead_letter',
      title: `Integration event failed permanently: ${p.provider ?? 'unknown'}`,
      body: String(p.error ?? '').slice(0, 300), payload: p,
    });
  },
};

export function registerHandler(type: string, handler: Handler): void { handlers[type] = handler; }

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const jobs = await jobsRepo.claimBatch(WORKER_ID, 10);
    for (const job of jobs) {
      const started = Date.now();
      try {
        const handler = handlers[job.type];
        if (!handler) throw new Error(`no handler for job type ${job.type}`);
        // 25s per-job budget (host query cap 30s — plan §11)
        await Promise.race([
          handler(job.payload, job.tenant_id),
          new Promise((_, rej) => setTimeout(() => rej(new Error('job budget exceeded (25s)')), 25_000)),
        ]);
        await jobsRepo.complete(job.id);
        logger.debug({ job: job.type, id: job.id, ms: Date.now() - started }, 'job done');
      } catch (e) {
        const msg = (e as Error).message;
        logger.error({ job: job.type, id: job.id, err: msg, attempts: job.attempts }, 'job failed');
        await jobsRepo.fail(job.id, job.attempts, msg);
        if (job.attempts + 1 >= 8) {
          await handlers['notify.dead_letter']({ provider: job.type, error: msg, jobId: job.id }, null).catch(() => undefined);
        }
      }
    }
  } catch (e) {
    logger.error({ err: e }, 'worker tick failed');
  } finally {
    running = false;
  }
}

export function startWorker(): void {
  if (timer) return;
  timer = setInterval(() => { void tick(); }, 5_000);
  timer.unref();
  logger.info({ workerId: WORKER_ID }, 'job worker started (5s tick)');
}

export function stopWorker(): void {
  if (timer) { clearInterval(timer); timer = null; }
}

export async function runOnce(): Promise<void> { await tick(); }
