import {
  createDb,
  createEmailQueue,
  createEs,
  createIndexQueue,
  createLogger,
  createRedis,
  ensureIndex,
  loadConfigOrExit,
  registerShutdown,
} from '@reachinbox/core';
import { createApp } from './app.js';
import { createOidcClient } from './auth/oidc.js';

const config = loadConfigOrExit();
const logger = createLogger(config, 'api');

const { pool, db } = createDb(config, logger);
const redis = createRedis(config, logger);
const es = createEs(config);
// BullMQ gets its own connection so queue traffic and session lookups never share one.
const queueRedis = createRedis(config, logger);
const queue = createEmailQueue(queueRedis);
const indexQueue = createIndexQueue(queueRedis, config);

// Elasticsearch being down must not stop the api: search answers 503 and the worker creates the index later.
void ensureIndex(es, config.ES_INDEX).catch((err: Error) => logger.warn({ err: err.message }, 'could not ensure the search index'));

const app = createApp({
  logger,
  config,
  db,
  redis,
  oidc: createOidcClient(config),
  queue,
  indexQueue,
  es,
  checks: {
    pg: () => pool.query('select 1'),
    // Fail fast while disconnected instead of queueing the ping until the 2s timeout.
    redis: async () => {
      if (redis.status !== 'ready') throw new Error(`redis status ${redis.status}`);
      await redis.ping();
    },
    es: async () => {
      if (!(await es.ping({}, { requestTimeout: 2000, maxRetries: 0 }))) throw new Error('es ping false');
    },
  },
});

// Don't pass a callback to listen(): Express 5 also calls it with the error when binding fails.
const server = app.listen(config.PORT);
server.once('listening', () => logger.info({ port: config.PORT }, 'api listening'));
server.once('error', (err) => {
  logger.fatal({ err: err.message }, 'api failed to start');
  process.exit(1);
});

registerShutdown(logger, [
  () => new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
    server.closeIdleConnections();
  }),
  () => queue.close(),
  () => indexQueue.close(),
  () => queueRedis.quit(),
  () => pool.end(),
  () => redis.quit(),
  () => es.close(),
]);
