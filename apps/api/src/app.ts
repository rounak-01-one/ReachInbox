import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import type { Redis } from 'ioredis';
import { pinoHttp } from 'pino-http';
import { withTimeout, type Config, type Db, type EmailJobData, type EsClient, type IndexJobData, type Logger } from '@reachinbox/core';
import type { Queue } from 'bullmq';
import { MAX_DELAY_SECONDS, type LimitsResponse } from '@reachinbox/shared';
import { originCheck } from './auth/middleware.js';
import type { OidcClient } from './auth/oidc.js';
import { authRouter, meRouter } from './auth/routes.js';
import { slackRouter } from './integrations/slack.js';
import { BULL_BOARD_PATH, bullBoardRouter } from './scheduler/admin.js';
import { campaignsRouter, sendersRouter } from './scheduler/campaigns.js';
import { emailsRouter } from './scheduler/emails.js';
import { requireAuth } from './auth/middleware.js';

export const PROBE_TIMEOUT_MS = 2000;

export type ReadinessChecks = Record<string, () => Promise<unknown>>;

export interface AppDeps {
  logger: Logger;
  /** One probe per dependency. Each must reject when the dependency is unhealthy. */
  checks: ReadinessChecks;
  config: Config;
  db: Db;
  redis: Redis;
  oidc: OidcClient;
  queue: Queue<EmailJobData>;
  indexQueue: Queue<IndexJobData>;
  es: EsClient;
}

// Only accept a caller-supplied id if it is short and boring; it ends up in logs and headers.
const SAFE_ID = /^[\w-]{8,64}$/;

export function createApp({ logger, checks, config, db, redis, oidc, queue, indexQueue, es }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');

  app.use(
    pinoHttp({
      logger,
      // The callback URL carries the OAuth code and state, so never log the query string.
      // Response headers carry Set-Cookie (session id) and Location (OAuth state/nonce), so log only the status.
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url?.split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
      genReqId: (req, res) => {
        const given = req.headers['x-request-id'];
        const id = typeof given === 'string' && SAFE_ID.test(given) ? given : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
    }),
  );
  // Bull Board ships inline scripts that the default CSP blocks, so relax the CSP for that route only.
  const strictHelmet = helmet();
  const boardHelmet = helmet({ contentSecurityPolicy: false });
  app.use((req, res, next) => (req.path.startsWith(BULL_BOARD_PATH) ? boardHelmet : strictHelmet)(req, res, next));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api', cors({ origin: config.WEB_ORIGIN, credentials: true }));
  app.use('/api', originCheck([config.WEB_ORIGIN, config.API_PUBLIC_URL]));
  app.use('/api/auth', authRouter({ config, db, redis, oidc }));
  app.use('/api/me', meRouter({ config, db, redis }));
  const scheduler = { config, db, redis, queue, indexQueue, es };
  app.get('/api/limits', requireAuth({ redis, config }), (_req, res) => {
    const limits: LimitsResponse = {
      minSendIntervalMs: config.MIN_SEND_INTERVAL_MS,
      maxEmailsPerHourPerSender: config.MAX_EMAILS_PER_HOUR_PER_SENDER,
      maxRecipientsPerCampaign: config.MAX_RECIPIENTS_PER_CAMPAIGN,
      maxDelaySeconds: MAX_DELAY_SECONDS,
    };
    res.json(limits);
  });
  app.use('/api/senders', sendersRouter(scheduler));
  app.use('/api/campaigns', campaignsRouter(scheduler));
  app.use('/api/emails', emailsRouter(scheduler));
  app.use('/api/integrations/slack', slackRouter({ config, db, redis }));
  app.use(BULL_BOARD_PATH, requireAuth({ redis, config }), bullBoardRouter(queue, indexQueue));

  // Liveness: always 200 while the process is up.
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Readiness: 200 only if every dependency answers within the timeout.
  app.get('/readyz', async (_req, res) => {
    const entries = await Promise.all(
      Object.entries(checks).map(async ([name, check]) => {
        try {
          await withTimeout(check(), PROBE_TIMEOUT_MS, name);
          return [name, 'ok'] as const;
        } catch (err) {
          logger.warn({ dependency: name, err: (err as Error).message }, 'readiness probe failed');
          return [name, 'down'] as const;
        }
      }),
    );
    const ready = entries.every(([, s]) => s === 'ok');
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable', ...Object.fromEntries(entries) });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  // Never leak stack traces or internals; body-parser errors carry a 4xx status we can pass through.
  const onError: ErrorRequestHandler = (err, req, res, _next) => {
    const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) req.log.error({ err }, 'unhandled error');
    const error =
      err?.type === 'entity.too.large' ? 'payload_too_large'
      : err?.type === 'entity.parse.failed' ? 'invalid_json'
      : status === 500 ? 'internal_error'
      : 'bad_request';
    res.status(status).json({ error });
  };
  app.use(onError);

  return app;
}
