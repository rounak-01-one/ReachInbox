import { Router, type Response } from 'express';
import { eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { users, type Config, type Db } from '@reachinbox/core';
import { meResponseSchema, type LoginErrorCode } from '@reachinbox/shared';
import { IdpUnavailableError, type IdClaims, type OidcClient } from './oidc.js';
import { requireAuth, sessionIdOf } from './middleware.js';
import { SESSION_COOKIE, createSession, destroySession, newToken, redisOp } from './session.js';

const OAUTH_COOKIE = 'rib_oauth';
const OAUTH_TTL_SECONDS = 600;

export interface AuthDeps {
  config: Config;
  db: Db;
  redis: Redis;
  oidc: OidcClient;
}

export function authRouter({ config, db, redis, oidc }: AuthDeps): Router {
  const router = Router();
  const secure = config.NODE_ENV === 'production';
  const redirectUri = `${config.API_PUBLIC_URL}/api/auth/google/callback`;
  const loginError = (res: Response, code: LoginErrorCode) =>
    res.redirect(`${config.WEB_ORIGIN}/login?error=${code}`);
  const oauthCookie = { httpOnly: true, sameSite: 'lax', secure, path: '/api/auth' } as const;
  const sessionCookie = { httpOnly: true, sameSite: 'lax', secure, path: '/' } as const;
  const failureCode = (err: unknown): LoginErrorCode =>
    err instanceof IdpUnavailableError ? 'idp_unavailable' : 'login_failed';

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/google', async (req, res) => {
    const state = newToken();
    const nonce = newToken();
    const codeVerifier = newToken();
    try {
      const url = await oidc.authorizationUrl({ redirectUri, state, nonce, codeVerifier });
      await redisOp(redis, () =>
        redis.set(`oauth:${state}`, JSON.stringify({ nonce, codeVerifier }), 'EX', OAUTH_TTL_SECONDS),
      );
      // Lax (not Strict): the callback is a cross-site top-level navigation from Google.
      res.cookie(OAUTH_COOKIE, state, { ...oauthCookie, maxAge: OAUTH_TTL_SECONDS * 1000 });
      res.redirect(url.toString());
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'login start failed');
      loginError(res, failureCode(err));
    }
  });

  router.get('/google/callback', async (req, res) => {
    const { state, error } = req.query;
    const cookieState = req.cookies?.[OAUTH_COOKIE];
    res.clearCookie(OAUTH_COOKIE, oauthCookie);
    if (typeof state !== 'string' || !state || state !== cookieState) return loginError(res, 'invalid_state');

    try {
      // GETDEL makes the state single-use: a replayed callback finds nothing.
      const stored = await redisOp(redis, () => redis.getdel(`oauth:${state}`));
      if (!stored) return loginError(res, 'invalid_state');
      if (error !== undefined) return loginError(res, error === 'access_denied' ? 'access_denied' : 'login_failed');

      const { nonce, codeVerifier } = JSON.parse(stored) as { nonce: string; codeVerifier: string };
      const callbackUrl = new URL(req.originalUrl, config.API_PUBLIC_URL);
      const claims = await oidc.exchange({ callbackUrl, state, nonce, codeVerifier });
      if (claims.email_verified !== true) return loginError(res, 'email_unverified');
      if (!claims.email) return loginError(res, 'login_failed');

      const user = await upsertUser(db, claims);
      const sid = await createSession(redis, config, user.id);
      res.cookie(SESSION_COOKIE, sid, { ...sessionCookie, maxAge: config.SESSION_ABSOLUTE_TTL_SECONDS * 1000 });
      res.redirect(`${config.WEB_ORIGIN}/`);
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'login failed');
      loginError(res, failureCode(err));
    }
  });

  router.post('/logout', async (req, res) => {
    const sid = sessionIdOf(req);
    res.clearCookie(SESSION_COOKIE, sessionCookie);
    try {
      if (sid) await destroySession(redis, config, sid);
      res.status(204).end();
    } catch (err) {
      // Not 204: the session was not actually destroyed.
      req.log.warn({ err: (err as Error).message }, 'logout failed');
      res.status(503).json({ error: 'service_unavailable' });
    }
  });

  return router;
}

export function meRouter({ config, db, redis }: Omit<AuthDeps, 'oidc'>): Router {
  const router = Router();
  router.get('/', requireAuth({ redis, config }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const [user] = await db.select().from(users).where(eq(users.id, req.userId!));
    if (!user) {
      // Session outlived its user row: end it.
      await destroySession(redis, config, sessionIdOf(req)!).catch(() => {});
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      return void res.status(401).json({ error: 'unauthenticated' });
    }
    res.json(meResponseSchema.parse({ id: user.id, email: user.email, name: user.name, avatarUrl: user.avatarUrl }));
  });
  return router;
}

/** Race-safe: concurrent first logins for one google_sub produce exactly one row. */
async function upsertUser(db: Db, claims: IdClaims) {
  const email = claims.email!.toLowerCase();
  const name = claims.name?.trim() || email.split('@')[0]!;
  const avatarUrl = claims.picture?.startsWith('https://') ? claims.picture : null;
  const [user] = await db
    .insert(users)
    .values({ googleSub: claims.sub, email, name, avatarUrl })
    .onConflictDoUpdate({
      target: users.googleSub,
      set: { email, name, avatarUrl, updatedAt: sql`now()` },
    })
    .returning();
  return user!;
}
