import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Config } from './config.js';

/** maxRetriesPerRequest must be null for BullMQ (blocking commands in workers). */
export function createRedis(config: Pick<Config, 'REDIS_URL'>, logger: Logger): Redis {
  const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  // Without a listener ioredis dumps every reconnect error to stderr; ECONNREFUSED is expected during an outage.
  redis.on('error', (err) => logger.warn({ err: err.message }, 'redis error'));
  return redis;
}
