import { createHmac, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { withTimeout, type Config } from '@reachinbox/core';

export const SESSION_COOKIE = 'rib_sid';

type SessionConfig = Pick<Config, 'SESSION_SECRET' | 'SESSION_IDLE_TTL_SECONDS' | 'SESSION_ABSOLUTE_TTL_SECONDS'>;

/**
 * ioredis queues commands while disconnected (BullMQ needs maxRetriesPerRequest: null), so a Redis outage
 * would hang requests. Fail fast instead, so callers can answer 503.
 */
export function redisOp<T>(redis: Redis, op: () => Promise<T>): Promise<T> {
  if (redis.status !== 'ready') return Promise.reject(new Error(`redis ${redis.status}`));
  return withTimeout(op(), 2000, 'redis');
}

export const newToken = () => randomBytes(32).toString('base64url');

/** Redis stores only the HMAC of the cookie value, so a Redis read leak yields no usable cookies. */
export const sessionKey = (secret: string, id: string) =>
  `sess:${createHmac('sha256', secret).update(id).digest('hex')}`;

export async function createSession(redis: Redis, config: SessionConfig, userId: string): Promise<string> {
  const id = newToken(); // a fresh id at every login: no session fixation
  await redisOp(redis, () =>
    redis.set(
      sessionKey(config.SESSION_SECRET, id),
      JSON.stringify({ userId, createdAt: Date.now() }),
      'EX',
      config.SESSION_IDLE_TTL_SECONDS,
    ),
  );
  return id;
}

/** Returns the userId and slides the idle TTL; null if unknown, expired or past the absolute cap. Throws if Redis is down. */
export async function getSession(redis: Redis, config: SessionConfig, id: string): Promise<string | null> {
  const key = sessionKey(config.SESSION_SECRET, id);
  const raw = await redisOp(redis, () => redis.getex(key, 'EX', config.SESSION_IDLE_TTL_SECONDS));
  if (!raw) return null;
  const { userId, createdAt } = JSON.parse(raw) as { userId: string; createdAt: number };
  if (Date.now() - createdAt > config.SESSION_ABSOLUTE_TTL_SECONDS * 1000) {
    await redisOp(redis, () => redis.del(key));
    return null;
  }
  return userId;
}

export async function destroySession(redis: Redis, config: SessionConfig, id: string): Promise<void> {
  await redisOp(redis, () => redis.del(sessionKey(config.SESSION_SECRET, id)));
}
