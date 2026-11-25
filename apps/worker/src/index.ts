import {
  createDb,
  createEmailQueue,
  createEs,
  createIndexQueue,
  createLogger,
  createMailer,
  createRedis,
  ensureIndex,
  loadConfigOrExit,
  registerShutdown,
  withTimeout,
} from '@reachinbox/core';
import { startIndexer } from './indexer.js';
import { reconcile, reconcileOnReconnect } from './reconcile.js';
import { startWorker } from './worker.js';

const config = loadConfigOrExit();
const logger = createLogger(config, 'worker');

// Pool sized so WORKER_CONCURRENCY parallel jobs cannot starve each other of connections.
const { pool, db } = createDb(config, logger, config.WORKER_CONCURRENCY + 5);
const redis = createRedis(config, logger);

try {
  await withTimeout(Promise.all([pool.query('select 1'), redis.ping()]), 10_000, 'dependency check');
} catch (err) {
  logger.fatal({ err: (err as Error).message }, 'worker cannot reach pg/redis');
  process.exit(1);
}

const mailer = createMailer(config.ENCRYPTION_KEY);
const queue = createEmailQueue(redis);
const indexQueue = createIndexQueue(redis, config);
const es = createEs(config);

// Elasticsearch being down must not stop sending: the indexer creates the index on its first job instead.
await ensureIndex(es, config.ES_INDEX).catch((err: Error) => logger.warn({ err: err.message }, 'could not ensure the search index'));

const reconcileDeps = { db, queue, indexQueue, config, logger };
await reconcile(reconcileDeps);
// Registered after the boot run, so the first 'ready' (already fired) cannot trigger a second pass.
reconcileOnReconnect(redis, reconcileDeps);
const worker = startWorker({ config, logger, db, redis, mailer, indexQueue });
const indexer = startIndexer({ config, logger, db, redis, es });
logger.info({ concurrency: config.WORKER_CONCURRENCY }, 'worker ready');

// close() waits for in-flight jobs to finish before anything else is torn down.
registerShutdown(logger, [
  () => worker.close(),
  () => indexer.close(),
  () => queue.close(),
  () => indexQueue.close(),
  async () => mailer.close(),
  () => pool.end(),
  () => es.close(),
  () => redis.quit(),
]);
