import { Router } from 'express';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { DONE_STATUSES, PENDING_STATUSES, campaigns, emails, searchEmails, senders } from '@reachinbox/core';
import type { EmailCounts, EmailDetail, EmailListItem, EmailListResponse, EmailSearchResponse } from '@reachinbox/shared';
import { requireAuth } from '../auth/middleware.js';
import type { SchedulerDeps } from './campaigns.js';

const querySchema = z.object({
  status: z.enum(['scheduled', 'sent']),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// offset <= 950 with limit <= 50 keeps every request inside the 1000-hit window.
const searchSchema = z.object({
  q: z.string().trim().min(1).max(200),
  status: z.enum(['scheduled', 'sent']).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(950).default(0),
});

const cursorSchema =z.tuple([z.iso.datetime(), z.uuid()]);
const encodeCursor = (t: Date, id: string) =>
  Buffer.from(JSON.stringify([t.toISOString(), id])).toString('base64url');
function decodeCursor(c: string) {
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(c, 'base64url').toString('utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const toItem = (r: {
  id: string;
  toEmail: string;
  subject: string;
  status: EmailListItem['status'];
  scheduledAt: Date;
  sentAt: Date | null;
  error: string | null;
}): EmailListItem => ({
  ...r,
  scheduledAt: r.scheduledAt.toISOString(),
  sentAt: r.sentAt ? r.sentAt.toISOString() : null,
});

export function emailsRouter({ config, db, redis, es }: SchedulerDeps): Router {
  const router = Router();
  router.use(requireAuth({ redis, config }));
  // Every query below is scoped by user_id (no IDOR).

  router.get('/counts', async (req, res) => {
    const [row] = await db
      .select({
        scheduled: sql<number>`(count(*) filter (where ${inArray(emails.status, [...PENDING_STATUSES])}))::int`,
        sent: sql<number>`(count(*) filter (where ${inArray(emails.status, [...DONE_STATUSES])}))::int`,
      })
      .from(emails)
      .where(eq(emails.userId, req.userId!));
    const counts: EmailCounts = { scheduled: row!.scheduled, sent: row!.sent };
    res.json(counts);
  });

  router.get('/', async (req, res) => {
    const q = querySchema.safeParse(req.query);
    if (!q.success) return void res.status(400).json({ error: 'validation_error' });
    const { status, limit } = q.data;
    const cursor = q.data.cursor === undefined ? undefined : decodeCursor(q.data.cursor);
    if (cursor === null) return void res.status(400).json({ error: 'invalid_cursor' });

    const pending = status === 'scheduled';
    // Keyset pagination: scheduled tab ascending by (scheduled_at, id), sent tab descending by (sent_at, id).
    const col = pending ? emails.scheduledAt : emails.sentAt;
    const after = cursor
      ? pending
        ? sql`(${col}, ${emails.id}) > (${cursor[0]}::timestamptz, ${cursor[1]}::uuid)`
        : sql`(${col}, ${emails.id}) < (${cursor[0]}::timestamptz, ${cursor[1]}::uuid)`
      : undefined;
    const rows = await db
      .select({
        id: emails.id,
        toEmail: emails.toEmail,
        subject: campaigns.subject,
        status: emails.status,
        scheduledAt: emails.scheduledAt,
        sentAt: emails.sentAt,
        error: emails.error,
      })
      .from(emails)
      .innerJoin(campaigns, eq(campaigns.id, emails.campaignId))
      .where(
        and(
          eq(emails.userId, req.userId!),
          inArray(emails.status, [...(pending ? PENDING_STATUSES : DONE_STATUSES)]),
          after,
        ),
      )
      // NULLS LAST on the sent tab matches the partial index created by the schema.
      .orderBy(
        pending
          ? sql`${emails.scheduledAt} asc, ${emails.id} asc`
          : sql`${emails.sentAt} desc nulls last, ${emails.id} desc nulls last`,
      )
      .limit(limit + 1);

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const body: EmailListResponse = {
      items: page.map(toItem),
      nextCursor:
        rows.length > limit && last ? encodeCursor(pending ? last.scheduledAt : last.sentAt!, last.id) : null,
    };
    res.json(body);
  });

  // Declared before /:id, or "search" would be read as an id.
  router.get('/search', async (req, res) => {
    const q = searchSchema.safeParse(req.query);
    if (!q.success) return void res.status(400).json({ error: 'validation_error' });
    try {
      const body: EmailSearchResponse = await searchEmails(es, config.ES_INDEX, { userId: req.userId!, ...q.data });
      res.json(body);
    } catch (err) {
      // Fixed body: raw Elasticsearch errors stay in the logs.
      req.log.warn({ err: (err as Error).message }, 'search failed');
      res.status(503).json({ error: 'search_unavailable' });
    }
  });

  router.get('/:id', async (req, res) => {
    // Malformed and foreign ids are both 404, so existence is never leaked.
    if (!z.uuid().safeParse(req.params.id).success) return void res.status(404).json({ error: 'not_found' });
    const [r] = await db
      .select({
        id: emails.id,
        toEmail: emails.toEmail,
        subject: campaigns.subject,
        status: emails.status,
        scheduledAt: emails.scheduledAt,
        sentAt: emails.sentAt,
        error: emails.error,
        bodyHtml: campaigns.bodyHtml,
        senderEmail: senders.email,
        attempts: emails.attempts,
        messageId: emails.messageId,
        campaignId: emails.campaignId,
      })
      .from(emails)
      .innerJoin(campaigns, eq(campaigns.id, emails.campaignId))
      .innerJoin(senders, eq(senders.id, campaigns.senderId))
      .where(and(eq(emails.id, req.params.id), eq(emails.userId, req.userId!)));
    if (!r) return void res.status(404).json({ error: 'not_found' });
    const detail: EmailDetail = {
      ...toItem(r),
      bodyHtml: r.bodyHtml,
      senderEmail: r.senderEmail,
      attempts: r.attempts,
      messageId: r.messageId,
      campaignId: r.campaignId,
    };
    res.json(detail);
  });

  return router;
}
