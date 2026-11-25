import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { and, asc, eq } from 'drizzle-orm';
import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';
import {
  campaigns,
  emails,
  enqueueEmails,
  queueIndex,
  senders,
  type Config,
  type Db,
  type EmailJobData,
  type EsClient,
  type IndexJobData,
} from '@reachinbox/core';
import { createCampaignSchema, type CampaignCreated, type SenderItem } from '@reachinbox/shared';
import { requireAuth } from '../auth/middleware.js';

const INSERT_CHUNK = 500;

const SANITIZE: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'a', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'span', 'div', 'hr', 'code', 'pre'],
  allowedAttributes: { a: ['href', 'title'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesAppliedToAttributes: ['href'],
};

export interface SchedulerDeps {
  config: Config;
  db: Db;
  redis: Redis;
  queue: Queue<EmailJobData>;
  indexQueue: Queue<IndexJobData>;
  es: EsClient;
}

const created = (c: { id: string; startAt: Date; delaySeconds: number; totalCount: number }): CampaignCreated => ({
  campaignId: c.id,
  total: c.totalCount,
  firstScheduledAt: c.startAt.toISOString(),
  lastScheduledAt: new Date(c.startAt.getTime() + (c.totalCount - 1) * c.delaySeconds * 1000).toISOString(),
});

export function sendersRouter({ config, db, redis }: SchedulerDeps): Router {
  const router = Router();
  router.use(requireAuth({ redis, config }));
  // Shared pool, not user data. Credentials are never selected.
  router.get('/', async (_req, res) => {
    const rows: SenderItem[] = await db
      .select({ id: senders.id, label: senders.label, email: senders.email })
      .from(senders)
      .orderBy(asc(senders.label));
    res.json(rows);
  });
  return router;
}

export function campaignsRouter({ config, db, redis, queue, indexQueue }: SchedulerDeps): Router {
  const router = Router();
  const schema = createCampaignSchema(config.MAX_RECIPIENTS_PER_CAMPAIGN);
  router.use(requireAuth({ redis, config }));

  router.post('/', async (req, res) => {
    const userId = req.userId!;
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
      return void res.status(400).json({ error: 'validation_error', details });
    }
    const input = parsed.data;
    const key = req.get('idempotency-key');
    if (key !== undefined && !z.uuid().safeParse(key).success) {
      return void res.status(400).json({ error: 'validation_error', details: [{ path: 'Idempotency-Key', message: 'must be a uuid' }] });
    }
    const bodyHtml = sanitizeHtml(input.bodyHtml, SANITIZE).trim();
    if (!bodyHtml) {
      return void res.status(400).json({ error: 'validation_error', details: [{ path: 'bodyHtml', message: 'empty after sanitizing' }] });
    }

    try {
      const [sender] = await db.select({ id: senders.id }).from(senders).where(eq(senders.id, input.senderId));
      if (!sender) return void res.status(400).json({ error: 'unknown_sender' });

      // A past startAt counts as now.
      const startMs = Math.max(input.startAt.getTime(), Date.now());
      const rows = input.recipients.map((toEmail, i) => ({
        id: randomUUID(),
        userId,
        toEmail,
        scheduledAt: new Date(startMs + i * input.delaySeconds * 1000),
      }));

      // Campaign + emails in one transaction. Enqueue only after commit: a zero-delay job that ran
      // before the commit would find no row and be lost.
      const campaign = await db.transaction(async (tx) => {
        const [c] = await tx
          .insert(campaigns)
          .values({
            userId,
            senderId: input.senderId,
            subject: input.subject,
            bodyHtml,
            startAt: new Date(startMs),
            delaySeconds: input.delaySeconds,
            hourlyLimit: input.hourlyLimit ?? null,
            totalCount: rows.length,
            idempotencyKey: key ?? null,
          })
          .onConflictDoNothing()
          .returning();
        if (!c) return null; // same Idempotency-Key already used by this user
        for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
          await tx
            .insert(emails)
            .values(rows.slice(i, i + INSERT_CHUNK).map((r) => ({ ...r, campaignId: c.id })))
            .onConflictDoNothing();
        }
        return c;
      });

      if (!campaign) {
        const [existing] = await db
          .select()
          .from(campaigns)
          .where(and(eq(campaigns.userId, userId), eq(campaigns.idempotencyKey, key!)));
        return void res.status(200).json(created(existing!));
      }

      try {
        await enqueueEmails(queue, config, rows);
      } catch (err) {
        // Nothing may stay scheduled without jobs we know about: undo. If even this fails, the rows are
        // still `scheduled` and the next worker boot's reconciliation enqueues them.
        req.log.error({ err: (err as Error).message }, 'enqueue failed, rolling back campaign');
        await db.delete(campaigns).where(eq(campaigns.id, campaign.id)).catch(() => {});
        return void res.status(503).json({ error: 'service_unavailable' });
      }
      // After the send jobs exist (a rolled-back campaign must not leave documents). Never throws.
      await queueIndex(indexQueue, rows.map((r) => r.id), req.log);
      res.status(201).json(created(campaign));
    } catch (err) {
      req.log.error({ err: (err as Error).message }, 'create campaign failed');
      res.status(503).json({ error: 'service_unavailable' });
    }
  });

  return router;
}
