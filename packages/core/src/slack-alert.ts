import { eq } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { Config } from './config.js';
import { decrypt } from './crypto.js';
import type { Db } from './db.js';
import type { Logger } from './logger.js';
import { HOUR_MS } from './rate-limit.js';
import { slackInstallations } from './schema.js';

export const SLACK_DEFAULT_BASE_URL = 'https://slack.com';
const FAILED_RETRY_TTL_SECONDS = 60;

type SlackConfig = Pick<Config, 'SLACK_API_BASE_URL'>;

export const slackBaseUrl = (c: SlackConfig) => (c.SLACK_API_BASE_URL ?? SLACK_DEFAULT_BASE_URL).replace(/\/$/, '');

/**
 * SSRF guard: a webhook URL is stored and posted to only if it is on Slack's webhook host (or, in tests,
 * on the fake Slack's origin). No credentials in the URL; `origin` also pins scheme and port.
 */
export function isAllowedWebhookUrl(raw: string, c: SlackConfig): boolean {
  try {
    const u = new URL(raw);
    const allowed = c.SLACK_API_BASE_URL ? new URL(c.SLACK_API_BASE_URL).origin : 'https://hooks.slack.com';
    return u.origin === allowed && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** Slack mrkdwn only needs these three escaped. */
export const escapeSlack = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface CapHit {
  userId: string;
  senderId: string;
  senderEmail: string;
  cap: number;
  resumeAt: Date;
}

export interface SlackAlertDeps {
  config: Pick<Config, 'ENCRYPTION_KEY' | 'SLACK_API_BASE_URL' | 'SLACK_HTTP_TIMEOUT_MS'>;
  db: Db;
  redis: Redis;
  logger: Logger;
}

/** Returns why the post failed, or null on success. Never throws, never includes the URL. */
async function post(url: string, text: string, timeoutMs: number): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      redirect: 'error', // a redirect could point the request somewhere we never validated
      signal: AbortSignal.timeout(timeoutMs),
    });
    await res.body?.cancel();
    return res.ok ? null : `http_${res.status}`;
  } catch (err) {
    return err instanceof Error ? err.name : 'unknown'; // `name` only: fetch error messages can carry the URL
  }
}

/**
 * Tell the campaign's owner that a sender hit its hourly cap. Looks the installation up NOW (so a later
 * connect works without a restart) and never throws: a Slack problem must not fail or delay an email job
 * for longer than SLACK_HTTP_TIMEOUT_MS.
 */
export async function alertCapHit({ config, db, redis, logger }: SlackAlertDeps, hit: CapHit): Promise<void> {
  let key: string | undefined;
  try {
    const [inst] = await db
      .select({ webhookUrlEnc: slackInstallations.webhookUrlEnc })
      .from(slackInstallations)
      .where(eq(slackInstallations.userId, hit.userId));
    // Not connected: skip without touching the dedupe key, so connecting later in the same hour still alerts.
    if (!inst) return void logger.debug({ senderId: hit.senderId }, 'slack not connected, alert skipped');

    // One message per user, sender and hour, however many jobs hit the cap. NX is atomic across workers.
    key = `slack:alert:${hit.userId}:${hit.senderId}:${Math.floor(Date.now() / HOUR_MS)}`;
    if (!(await redis.set(key, '1', 'EX', 2 * 3600, 'NX'))) return;

    const url = decrypt(inst.webhookUrlEnc, config.ENCRYPTION_KEY);
    if (!isAllowedWebhookUrl(url, config)) throw new Error('stored webhook url not allowed');
    const text =
      `:warning: Sender *${escapeSlack(hit.senderEmail)}* hit its hourly limit of ${hit.cap} emails. ` +
      `Remaining emails are rescheduled from ${hit.resumeAt.toISOString()}; nothing is dropped.`;
    const failure = await post(url, text, config.SLACK_HTTP_TIMEOUT_MS);
    if (failure) {
      logger.warn({ senderId: hit.senderId, reason: failure }, 'slack alert failed');
      // Let a later capped job try again soon instead of staying silent for the rest of the hour.
      await redis.expire(key, FAILED_RETRY_TTL_SECONDS);
    }
  } catch (err) {
    logger.warn({ senderId: hit.senderId, reason: (err as Error).message }, 'slack alert error');
    if (key) await redis.expire(key, FAILED_RETRY_TTL_SECONDS).catch(() => {});
  }
}
