import type { Redis } from 'ioredis';
import type { Queue } from 'bullmq';
import { and, eq, gt, inArray, lt } from 'drizzle-orm';
import {
  emails,
  enqueueEmails,
  queueIndex,
  type Config,
  type Db,
  type EmailJobData,
  type IndexJobData,
  type Logger,
} from '@reachinbox/core';

const PAGE = 500;

/**
 * Runs at worker boot and again whenever the worker's Redis connection comes back (an event, not a timer):
 * a Redis restart can lose up to a second of jobs (AOF everysec) while this worker keeps running.
 * Postgres is the source of truth, Redis is a cache of "when":
 *  - every `scheduled`/`rate_limited` row gets its job re-added under the same jobId (a no-op if the
 *    job already exists), which repairs a wiped Redis or an enqueue that failed after commit;
 *  - `sending` rows older than the timeout died mid-send: flagged `uncertain_delivery`, never resent.
 */
export async function reconcile(deps: {
  db: Db;
  queue: Queue<EmailJobData>;
  indexQueue: Queue<IndexJobData>;
  config: Config;
  logger: Logger;
}): Promise<{ requeued: number; uncertain: number }> {
  const { db, queue, indexQueue, config, logger } = deps;
  let last = '00000000-0000-0000-0000-000000000000';
  let requeued = 0;
  for (;;) {
    // Keyset pages, so memory stays bounded however many emails are pending.
    const rows = await db
      .select({ id: emails.id, scheduledAt: emails.scheduledAt })
      .from(emails)
      .where(and(inArray(emails.status, ['scheduled', 'rate_limited']), gt(emails.id, last)))
      .orderBy(emails.id)
      .limit(PAGE);
    if (!rows.length) break;
    await enqueueEmails(queue, config, rows);
    requeued += rows.length;
    last = rows[rows.length - 1]!.id;
  }

  const now = new Date();
  const stuck = await db
    .update(emails)
    .set({ status: 'failed', error: 'uncertain_delivery', sentAt: now, updatedAt: now })
    .where(
      and(eq(emails.status, 'sending'), lt(emails.updatedAt, new Date(now.getTime() - config.SENDING_STUCK_TIMEOUT_MS))),
    )
    .returning({ id: emails.id });
  await queueIndex(indexQueue, stuck.map((r) => r.id), logger);

  logger.info({ requeued, uncertain: stuck.length }, 'reconciliation done');
  return { requeued, uncertain: stuck.length };
}

/** Re-runs reconcile each time the Redis connection becomes ready again. Never overlaps itself. */
export function reconcileOnReconnect(redis: Redis, deps: Parameters<typeof reconcile>[0]): void {
  let running = false;
  redis.on('ready', () => {
    if (running) return;
    running = true;
    deps.logger.info('redis connection restored, reconciling');
    reconcile(deps)
      .catch((err: Error) => deps.logger.error({ err: err.message }, 'reconcile after reconnect failed'))
      .finally(() => (running = false));
  });
}
