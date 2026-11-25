import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Config } from './config.js';

export const EMAIL_QUEUE = 'email-send';
export interface EmailJobData {
  emailId: string;
  /** Slot reserved by the rate limiter; `att` is the email's DB attempt count when it was reserved. */
  rsv?: { slotAt: number; att: number };
}

export const createEmailQueue = (connection: Redis) =>
  new Queue<EmailJobData>(EMAIL_QUEUE, { connection });

export const ES_INDEX_QUEUE = 'es-index';
/** Only the id: the indexer reads the latest row at run time, so stale or duplicate jobs converge on the newest state. */
export interface IndexJobData {
  emailId: string;
}

/** No fixed jobId on purpose: de-duplicating by email id would drop a job that arrives while an older one runs. */
export const createIndexQueue = (
  connection: Redis,
  config: Pick<Config, 'ES_INDEX_MAX_ATTEMPTS' | 'ES_INDEX_RETRY_BACKOFF_MS'>,
) =>
  new Queue<IndexJobData>(ES_INDEX_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: config.ES_INDEX_MAX_ATTEMPTS,
      backoff: { type: 'exponential', delay: config.ES_INDEX_RETRY_BACKOFF_MS },
      removeOnComplete: { age: 3600 },
      removeOnFail: { age: 86_400 },
    },
  });

const CHUNK = 500;

/**
 * Adds one delayed job per email, `jobId = email id`, so adding twice is a no-op (BullMQ ignores a
 * duplicate id). Chunked so a big campaign never builds one giant Redis payload.
 */
export async function enqueueEmails(
  queue: Queue<EmailJobData>,
  config: Pick<Config, 'SEND_MAX_ATTEMPTS' | 'SEND_RETRY_BACKOFF_MS'>,
  items: Array<{ id: string; scheduledAt: Date }>,
): Promise<void> {
  const now = Date.now();
  for (let i = 0; i < items.length; i += CHUNK) {
    await queue.addBulk(
      items.slice(i, i + CHUNK).map(({ id, scheduledAt }) => ({
        name: 'send',
        data: { emailId: id },
        opts: {
          jobId: id,
          delay: Math.max(0, scheduledAt.getTime() - now),
          attempts: config.SEND_MAX_ATTEMPTS,
          backoff: { type: 'exponential', delay: config.SEND_RETRY_BACKOFF_MS },
          removeOnComplete: { age: 3600 },
          removeOnFail: { age: 86_400 },
        },
      })),
    );
  }
}
