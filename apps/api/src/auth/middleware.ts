import type { Request, RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import type { Config } from '@reachinbox/core';
import { SESSION_COOKIE, getSession } from './session.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- the only way to extend Express's Request
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

export const sessionIdOf = (req: Request): string | undefined => {
  const v = req.cookies?.[SESSION_COOKIE];
  return typeof v === 'string' && v ? v : undefined;
};

type Deps = { redis: Redis; config: Config };

/** 401 without a valid session; 503 (not 401) if Redis is down, so an outage does not look like a logout. */
export const requireAuth =
  ({ redis, config }: Deps): RequestHandler =>
  async (req, res, next) => {
    const id = sessionIdOf(req);
    if (!id) return void res.status(401).json({ error: 'unauthenticated' });
    try {
      const userId = await getSession(redis, config, id);
      if (!userId) return void res.status(401).json({ error: 'unauthenticated' });
      req.userId = userId;
      next();
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'session lookup failed');
      res.status(503).json({ error: 'service_unavailable' });
    }
  };

/** Rejects state-changing /api requests whose Origin is not ours. Requests without Origin (curl, server-to-server) pass. */
export const originCheck =
  (allowed: string[]): RequestHandler =>
  (req, res, next) => {
    const safeMethod = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
    const origin = req.headers.origin;
    if (safeMethod || origin === undefined || allowed.includes(origin)) return next();
    res.status(403).json({ error: 'forbidden_origin' });
  };
