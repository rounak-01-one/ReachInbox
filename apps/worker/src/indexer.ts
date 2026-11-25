import { Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import {
  ES_INDEX_QUEUE,
  indexEmail,
  type Config,
  type Db,
  type EsClient,
  type IndexJobData,
  type Logger,
} from '@reachinbox/core';

export interface IndexerDeps {
  config: Config;
  logger: Logger;
  db: Db;
  redis: Redis;
  es: EsClient;
}

/**
 * Consumes the `es-index` queue. Elasticsearch trouble throws, so BullMQ retries with backoff; it never
 * touches the email-send queue, which is what keeps sending independent of search.
 */
export function startIndexer({ config, logger, db, redis, es }: IndexerDeps): Worker<IndexJobData> {
  const worker = new Worker<IndexJobData>(
    ES_INDEX_QUEUE,
    (job) => indexEmail({ db, es, index: config.ES_INDEX }, job.data.emailId),
    { connection: redis, concurrency: config.WORKER_CONCURRENCY },
  );
  worker.on('error', (err) => logger.warn({ err: err.message }, 'indexer error'));
  worker.on('failed', (job, err) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      logger.error({ emailId: job.data.emailId, err: err.message }, 'index job gave up; run `pnpm es:backfill` to repair');
    }
  });
  return worker;
}
