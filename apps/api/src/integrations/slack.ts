import { Router, type Response } from 'express';
import { eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { encrypt, isAllowedWebhookUrl, slackBaseUrl, slackInstallations, type Config, type Db } from '@reachinbox/core';
import { requireAuth } from '../auth/middleware.js';
import { newToken, redisOp } from '../auth/session.js';

const STATE_TTL_SECONDS = 600;
const EXCHANGE_TIMEOUT_MS = 5000;

export interface SlackDeps {
  config: Config;
  db: Db;
  redis: Redis;
}

type FailureReason = 'denied' | 'invalid_state' | 'exchange_failed' | 'no_webhook';

// Only the fields we use; Slack sends many more.
const tokenResponse = z.object({
  ok: z.boolean(),
  team: z.object({ id: z.string(), name: z.string().optional() }).optional(),
  incoming_webhook: z.object({ url: z.string(), channel: z.string().optional() }).optional(),
});

export function slackRouter({ config, db, redis }: SlackDeps): Router {
  const router = Router();
  const base = slackBaseUrl(config);
  const redirectUri = `${config.API_PUBLIC_URL}/api/integrations/slack/callback`;
  // Never put the code, a token or a URL in a redirect: only a short reason code.
  const finish = (res: Response, reason?: FailureReason) =>
    res.redirect(`${config.WEB_ORIGIN}/?slack=${reason ? `error&reason=${reason}` : 'connected'}`);

  router.use(requireAuth({ redis, config }));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Slack is optional until configured; the api still boots without it.
    if (!config.SLACK_CLIENT_ID || !config.SLACK_CLIENT_SECRET) {
      return void res.status(503).json({ error: 'slack_not_configured' });
    }
    next();
  });

  router.get('/', async (req, res) => {
    const [inst] = await db
      .select({ channel: slackInstallations.channel, teamName: slackInstallations.teamName })
      .from(slackInstallations)
      .where(eq(slackInstallations.userId, req.userId!));
    // The webhook URL is deliberately never selected.
    res.json(inst ? { connected: true, channel: inst.channel, ...(inst.teamName && { teamName: inst.teamName }) } : { connected: false });
  });

  router.get('/connect', async (req, res) => {
    const state = newToken();
    try {
      await redisOp(redis, () => redis.set(`slackoauth:${state}`, req.userId!, 'EX', STATE_TTL_SECONDS));
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'slack connect failed');
      return void res.status(503).json({ error: 'service_unavailable' });
    }
    const url = new URL('/oauth/v2/authorize', base);
    url.search = new URLSearchParams({
      client_id: config.SLACK_CLIENT_ID!,
      scope: 'incoming-webhook',
      redirect_uri: redirectUri,
      state,
    }).toString();
    res.redirect(url.toString());
  });

  router.get('/callback', async (req, res) => {
    const { state, code, error } = req.query;
    try {
      // GETDEL: a state works once. Bound to the session user, so a forged or replayed callback
      // cannot attach someone else's Slack to this account.
      const owner = typeof state === 'string' && state ? await redisOp(redis, () => redis.getdel(`slackoauth:${state}`)) : null;
      if (owner !== req.userId) return finish(res, 'invalid_state');
      if (error !== undefined) return finish(res, error === 'access_denied' ? 'denied' : 'exchange_failed');
      if (typeof code !== 'string' || !code) return finish(res, 'exchange_failed');

      let parsed: z.infer<typeof tokenResponse>;
      try {
        const r = await fetch(new URL('/api/oauth.v2.access', base), {
          method: 'POST',
          body: new URLSearchParams({
            client_id: config.SLACK_CLIENT_ID!,
            client_secret: config.SLACK_CLIENT_SECRET!,
            code,
            redirect_uri: redirectUri,
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
        });
        parsed = tokenResponse.parse(await r.json());
      } catch (err) {
        req.log.warn({ reason: (err as Error).name }, 'slack token exchange failed');
        return finish(res, 'exchange_failed');
      }
      if (!parsed.ok) return finish(res, 'exchange_failed');
      const hook = parsed.incoming_webhook;
      if (!hook || !isAllowedWebhookUrl(hook.url, config)) return finish(res, 'no_webhook');

      const values = {
        teamId: parsed.team?.id ?? 'unknown',
        teamName: parsed.team?.name ?? null,
        channel: hook.channel ?? 'unknown',
        webhookUrlEnc: encrypt(hook.url, config.ENCRYPTION_KEY),
      };
      await db
        .insert(slackInstallations)
        .values({ userId: req.userId!, ...values })
        .onConflictDoUpdate({ target: slackInstallations.userId, set: { ...values, updatedAt: sql`now()` } });
      finish(res);
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'slack callback failed');
      finish(res, 'exchange_failed');
    }
  });

  router.delete('/', async (req, res) => {
    await db.delete(slackInstallations).where(eq(slackInstallations.userId, req.userId!));
    res.status(204).end();
  });

  return router;
}
