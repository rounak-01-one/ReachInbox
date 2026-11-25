import { z } from 'zod';

const base64Key32 = z
  .string()
  .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64-encoded');

const int = (def: number) => z.coerce.number().int().positive().default(def);

const GOOGLE_ISSUER = 'https://accounts.google.com';

// Slack credentials are optional: without them the Slack routes answer 503.
const baseSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  PORT: int(4000),
  WEB_ORIGIN: z.url().default('http://localhost:5173'),
  API_PUBLIC_URL: z.url().default('http://localhost:4000'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  ELASTICSEARCH_URL: z.url(),
  // Tests use a separate index (`emails_test`), like the `_test` database.
  ES_INDEX: z.string().regex(/^[a-z0-9_-]+$/).default('emails'),
  ES_INDEX_MAX_ATTEMPTS: int(10),
  ES_INDEX_RETRY_BACKOFF_MS: int(1000),
  ES_REQUEST_TIMEOUT_MS: int(3000),
  SESSION_SECRET: z.string().min(32),
  ENCRYPTION_KEY: base64Key32,
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  GOOGLE_ISSUER_URL: z.url().default(GOOGLE_ISSUER),
  SESSION_IDLE_TTL_SECONDS: int(604_800),
  SESSION_ABSOLUTE_TTL_SECONDS: int(2_592_000),
  SLACK_CLIENT_ID: z.string().min(1).optional(),
  SLACK_CLIENT_SECRET: z.string().min(1).optional(),
  SLACK_HTTP_TIMEOUT_MS: int(3000),
  // Tests point this at tools/fake-slack; its origin then also counts as the allowed webhook origin.
  SLACK_API_BASE_URL: z.url().optional(),
  WORKER_CONCURRENCY: int(5),
  MIN_SEND_INTERVAL_MS: int(2000),
  MAX_EMAILS_PER_HOUR_PER_SENDER: int(200),
  SEND_MAX_ATTEMPTS: int(3),
  SENDING_STUCK_TIMEOUT_MS: int(300_000),
  MAX_RECIPIENTS_PER_CAMPAIGN: int(5000),
  SEND_RETRY_BACKOFF_MS: int(5000),
  // Also the BullMQ lock duration: how long a killed worker's jobs stay "active" before another worker takes them.
  WORKER_STALLED_INTERVAL_MS: int(30_000),
});

// A non-Google issuer (the fake IdP) and a Slack base URL override (the fake Slack) are only acceptable outside production.
export const envSchema = baseSchema
  .refine((c) => c.NODE_ENV !== 'production' || c.GOOGLE_ISSUER_URL.replace(/\/$/, '') === GOOGLE_ISSUER, {
    path: ['GOOGLE_ISSUER_URL'],
    message: 'must be https://accounts.google.com in production',
  })
  .refine((c) => c.NODE_ENV !== 'production' || c.SLACK_API_BASE_URL === undefined, {
    path: ['SLACK_API_BASE_URL'],
    message: 'must not be set in production',
  });

export type Config = z.infer<typeof envSchema>;

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n${issues.map((i) => `  - ${i}`).join('\n')}`);
  }
}

/** Pure and throwing, so it is unit-testable. Values are never echoed, only key names and reasons. */
export function parseConfig(env: Record<string, string | undefined>): Config {
  // An empty string in .env (e.g. `GOOGLE_CLIENT_ID=`) means "unset".
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''));
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  return result.data;
}

/** Process entrypoints call this: print the problem and exit non-zero rather than boot half-configured. */
export function loadConfigOrExit(env: Record<string, string | undefined> = process.env): Config {
  try {
    return parseConfig(env);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }
}
