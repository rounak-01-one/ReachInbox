import { Worker } from 'bullmq';
import { and, eq, inArray } from 'drizzle-orm';
import { EMAIL_QUEUE, emails, queueIndex, type EmailJobData } from '@reachinbox/core';
import { createProcessor, type ProcessorDeps } from './processor.js';

/** The BullMQ worker: `WORKER_CONCURRENCY` jobs in parallel in this process; start more processes to scale. */
export function startWorker(deps: ProcessorDeps): Worker<EmailJobData> {
  const { config, logger, db, redis, indexQueue } = deps;
  const worker = new Worker<EmailJobData>(EMAIL_QUEUE, createProcessor(deps), {
    connection: redis,
    concurrency: config.WORKER_CONCURRENCY,
    // A killed worker's jobs are redelivered once their lock expires; the processor never resends them.
    lockDuration: config.WORKER_STALLED_INTERVAL_MS,
    stalledInterval: config.WORKER_STALLED_INTERVAL_MS,
  });
  worker.on('error', (err) => logger.warn({ err: err.message }, 'worker error'));

  // Out of BullMQ attempts through errors other than a retryable SMTP one (e.g. a Postgres blip): make
  // the email visibly failed instead of leaving a `scheduled` row that has no job.
  worker.on('failed', (job, err) => {
    if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
    db.update(emails)
      .set({ status: 'failed', error: err.message.slice(0, 500), sentAt: new Date(), updatedAt: new Date() })
      .where(and(eq(emails.id, job.data.emailId), inArray(emails.status, ['scheduled', 'rate_limited'])))
      .then(() => queueIndex(indexQueue, [job.data.emailId], logger))
      .catch((e: Error) => logger.error({ err: e.message, emailId: job.data.emailId }, 'could not mark exhausted job failed'));
  });
  return worker;
}
