import { DelayedError, type Job, type Queue } from 'bullmq';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import {
  alertCapHit,
  campaigns,
  classifySmtpError,
  emails,
  reserveSlot,
  senders,
  queueIndex,
  type Config,
  type Db,
  type EmailJobData,
  type IndexJobData,
  type Logger,
  type Mailer,
} from '@reachinbox/core';

export interface ProcessorDeps {
  config: Config;
  logger: Logger;
  db: Db;
  redis: Redis;
  mailer: Mailer;
  /** Every committed state change (except the transient `sending`) queues an index job. Never throws. */
  indexQueue: Queue<IndexJobData>;
}

/** A job that wakes this much before its reserved slot is still allowed to run. */
const EARLY_TOLERANCE_MS = 5;
const CLAIMABLE = ['scheduled', 'rate_limited'] as const;

const trim = (s: string) => s.slice(0, 500);
const smtpMessage = (err: unknown) => {
  const e = err as { response?: unknown; message?: unknown };
  return trim(String(e?.response ?? e?.message ?? err));
};

/**
 * One job = one email. Order is: load -> reserve a send slot -> claim in the DB -> SMTP -> record outcome.
 * "Reserve first, claim last": a crash while waiting for a slot must not leave a `sending` row that was
 * never actually sent (it would be flagged uncertain_delivery wrongly). SMTP is never called without a
 * successful claim, which is what makes duplicates impossible.
 */
export function createProcessor({ config, logger, db, redis, mailer, indexQueue }: ProcessorDeps) {
  const index = (id: string) => queueIndex(indexQueue, [id], logger);
  const finish = async (id: string, set: { status: 'sent' | 'failed'; error?: string | null; messageId?: string }) => {
    // `status = 'sending'` guard: a stale worker cannot overwrite a newer outcome.
    await db
      .update(emails)
      .set({ ...set, sentAt: new Date(), updatedAt: new Date() })
      .where(and(eq(emails.id, id), eq(emails.status, 'sending')));
    await index(id);
  };

  async function attempt(job: Job<EmailJobData>, token: string | undefined, state: { smtpPossible: boolean }): Promise<void> {
    const { emailId } = job.data;
    const log = logger.child({ jobId: job.id, emailId });
    const delayTo = async (at: number): Promise<never> => {
      await job.moveToDelayed(at, token);
      throw new DelayedError();
    };

    // 1. Load.
    const [row] = await db
      .select({ email: emails, campaign: campaigns, sender: senders })
      .from(emails)
      .innerJoin(campaigns, eq(campaigns.id, emails.campaignId))
      .innerJoin(senders, eq(senders.id, campaigns.senderId))
      .where(eq(emails.id, emailId));
    if (!row) return;
    const { email, campaign, sender } = row;

    if (email.status === 'sending') {
      // A previous run died mid-send (BullMQ redelivered a stalled job). Never resend: wait out the
      // timeout in case that run is merely slow, then flag it. No timer needed: the job is just re-delayed.
      const deadline = email.updatedAt.getTime() + config.SENDING_STUCK_TIMEOUT_MS;
      if (Date.now() < deadline) return delayTo(deadline);
      await finish(email.id, { status: 'failed', error: 'uncertain_delivery' });
      log.warn('stuck in sending, marked uncertain_delivery');
      return;
    }
    if (!(CLAIMABLE as readonly string[]).includes(email.status)) return; // already handled

    // 2. Reserve a slot (min interval + hourly cap), once per attempt.
    const rsv = job.data.rsv;
    const now = Date.now();
    if (rsv && rsv.att === email.attempts) {
      if (now < rsv.slotAt - EARLY_TOLERANCE_MS) return delayTo(rsv.slotAt); // woke early
    } else {
      const cap = Math.min(config.MAX_EMAILS_PER_HOUR_PER_SENDER, campaign.hourlyLimit ?? Infinity);
      const { slotMs, capped } = await reserveSlot(redis, sender.id, now, config.MIN_SEND_INTERVAL_MS, cap);
      if (slotMs > now + EARLY_TOLERANCE_MS) {
        await job.updateData({ emailId, rsv: { slotAt: slotMs, att: email.attempts } });
        // The UI always shows the real expected send time.
        await db
          .update(emails)
          .set({ scheduledAt: new Date(slotMs), status: capped ? 'rate_limited' : 'scheduled', updatedAt: new Date() })
          .where(and(eq(emails.id, email.id), inArray(emails.status, [...CLAIMABLE])));
        await index(email.id); // new scheduled_at (and maybe rate_limited)
        if (capped) {
          log.info({ senderId: sender.id, slotAt: new Date(slotMs).toISOString() }, 'hourly cap hit, deferred');
          // Never throws; waits at most SLACK_HTTP_TIMEOUT_MS. The email is already parked above, so Slack cannot change its fate.
          await alertCapHit(
            { config, db, redis, logger: log },
            { userId: campaign.userId, senderId: sender.id, senderEmail: sender.email, cap, resumeAt: new Date(slotMs) },
          );
        }
        return delayTo(slotMs);
      }
    }

    // 3. Claim. Exactly one concurrent claimer gets a row back.
    const [claimed] = await db
      .update(emails)
      .set({ status: 'sending', attempts: sql`${emails.attempts} + 1`, updatedAt: new Date() })
      .where(and(eq(emails.id, email.id), inArray(emails.status, [...CLAIMABLE])))
      .returning({ attempts: emails.attempts });
    if (!claimed) return;
    state.smtpPossible = true;

    // 4. Send.
    let sent;
    try {
      sent = await mailer.send(sender, {
        messageId: `<${email.id}@reachinbox.local>`,
        fromName: sender.label,
        fromEmail: sender.email,
        to: email.toEmail,
        subject: campaign.subject,
        html: campaign.bodyHtml,
      });
    } catch (err) {
      // 5b. Outcome of a failed send.
      const message = smtpMessage(err);
      const kind = classifySmtpError(err);
      if (kind === 'uncertain') {
        await finish(email.id, { status: 'failed', error: 'uncertain_delivery' });
        log.warn({ reason: message }, 'delivery uncertain, not retrying');
        return;
      }
      if (kind === 'permanent' || claimed.attempts >= config.SEND_MAX_ATTEMPTS) {
        await finish(email.id, { status: 'failed', error: message });
        log.warn({ reason: message, attempts: claimed.attempts }, 'send failed');
        return;
      }
      // Retryable: we know the server did not accept it. Back to `scheduled`; BullMQ retries with backoff.
      await db
        .update(emails)
        .set({ status: 'scheduled', error: message, updatedAt: new Date() })
        .where(and(eq(emails.id, email.id), eq(emails.status, 'sending')));
      await index(email.id);
      log.warn({ reason: message, attempts: claimed.attempts }, 'send failed, will retry');
      throw new Error(message, { cause: err });
    }

    // 5a. Success. If this write fails the row stays `sending` and is never resent (at-most-once).
    await finish(email.id, { status: 'sent', error: null, messageId: sent.messageId });
    log.info({ previewUrl: sent.previewUrl }, 'sent');
  }

  return async function process(job: Job<EmailJobData>, token?: string): Promise<void> {
    const state = { smtpPossible: false };
    try {
      await attempt(job, token, state);
    } catch (err) {
      if (err instanceof DelayedError || state.smtpPossible) throw err;
      // Postgres or Redis failed before anything could be sent. Nothing happened to the email, so wait and
      // try again instead of burning BullMQ attempts (which would end as a permanent `failed` for a mail
      // that was never tried). Still throws if Redis itself is gone; the worker cannot run then anyway.
      logger.warn({ jobId: job.id, emailId: job.data.emailId, err: (err as Error).message }, 'infrastructure error before send, retrying');
      await job.moveToDelayed(Date.now() + config.SEND_RETRY_BACKOFF_MS, token);
      throw new DelayedError();
    }
  };
}
