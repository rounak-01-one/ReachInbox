import type { Client } from '@elastic/elasticsearch';
import type { Queue } from 'bullmq';
import { asc, eq, gt, type SQL } from 'drizzle-orm';
import type { Db } from './db.js';
import type { Logger } from './logger.js';
import type { IndexJobData } from './queue.js';
import { DONE_STATUSES, PENDING_STATUSES, campaigns, emails, senders, type EmailStatus } from './schema.js';

const CHUNK = 500;
/** Search never reports (or pages into) more than this many hits. */
export const MAX_SEARCH_HITS = 1000;

/** Fire-and-forget: an index enqueue can never fail or delay a send (same rule as the Slack alert). */
export async function queueIndex(queue: Queue<IndexJobData>, ids: string[], logger: Logger): Promise<void> {
  try {
    for (let i = 0; i < ids.length; i += CHUNK) {
      await queue.addBulk(ids.slice(i, i + CHUNK).map((emailId) => ({ name: 'index', data: { emailId } })));
    }
  } catch (err) {
    logger.warn({ err: (err as Error).message, count: ids.length }, 'could not queue index jobs; index is stale until the next change or a backfill');
  }
}

// ---- Index definition -------------------------------------------------------------------------------

const MAPPING = {
  settings: {
    number_of_shards: 1,
    number_of_replicas: 0, // single node: replicas would only leave the index yellow
    analysis: {
      tokenizer: { email_split: { type: 'pattern', pattern: '[^a-zA-Z0-9]+' } },
      analyzer: {
        // ada.lovelace@example.com -> ada, lovelace, example, com
        email_text: { type: 'custom', tokenizer: 'email_split', filter: ['lowercase'] },
        // The body is HTML: tag names must not match.
        html_text: { type: 'custom', tokenizer: 'standard', char_filter: ['html_strip'], filter: ['lowercase'] },
      },
    },
  },
  mappings: {
    _source: { excludes: ['body'] }, // searchable, but not stored
    properties: {
      user_id: { type: 'keyword' },
      campaign_id: { type: 'keyword' },
      sender_email: { type: 'keyword' },
      to_email: { type: 'keyword', fields: { text: { type: 'text', analyzer: 'email_text' } } },
      subject: { type: 'text' },
      body: { type: 'text', analyzer: 'html_text' },
      status: { type: 'keyword' },
      scheduled_at: { type: 'date' },
      sent_at: { type: 'date' },
      error: { type: 'keyword', index: false, doc_values: false }, // returned with hits, never searched
    },
  },
} as const;

const isStatus = (err: unknown, code: number) => (err as { meta?: { statusCode?: number } })?.meta?.statusCode === code;

/** Creates the index with the right mapping if missing. A concurrent creator winning the race is fine. */
export async function ensureIndex(es: Client, index: string): Promise<void> {
  if (await es.indices.exists({ index })) return;
  try {
    await es.indices.create({ index, ...MAPPING });
  } catch (err) {
    if ((err as { meta?: { body?: { error?: { type?: string } } } })?.meta?.body?.error?.type !== 'resource_already_exists_exception') throw err;
  }
}

/** Deleting an index is only allowed for `*_test` indexes, unless the caller is the backfill script (`force`). */
export async function recreateIndex(es: Client, index: string, force = false): Promise<void> {
  if (!force && !index.endsWith('_test')) throw new Error(`refusing to delete index "${index}"`);
  await es.indices.delete({ index }, { ignore: [404] });
  await ensureIndex(es, index);
}

// ---- Documents --------------------------------------------------------------------------------------

export interface EmailDoc {
  user_id: string;
  campaign_id: string;
  sender_email: string;
  to_email: string;
  subject: string;
  body: string;
  status: EmailStatus;
  scheduled_at: string;
  sent_at: string | null;
  error: string | null;
}

const docColumns = { email: emails, campaign: campaigns, sender: senders };

/** One page of rows joined for indexing. Postgres is the source of truth; this is the only place a document is built. */
const loadRows = (db: Db, where: SQL | undefined, limit?: number) => {
  const q = db
    .select(docColumns)
    .from(emails)
    .innerJoin(campaigns, eq(campaigns.id, emails.campaignId))
    .innerJoin(senders, eq(senders.id, campaigns.senderId))
    .where(where)
    .orderBy(asc(emails.id));
  return limit ? q.limit(limit) : q;
};
type Row = Awaited<ReturnType<typeof loadRows>>[number];

const toDoc = ({ email, campaign, sender }: Row): EmailDoc => ({
  user_id: email.userId,
  campaign_id: email.campaignId,
  sender_email: sender.email,
  to_email: email.toEmail,
  subject: campaign.subject,
  body: campaign.bodyHtml,
  status: email.status,
  scheduled_at: email.scheduledAt.toISOString(),
  sent_at: email.sentAt ? email.sentAt.toISOString() : null,
  error: email.error,
});

/** External version = last update time: an older write can never overwrite a newer document. */
const versionOf = (row: Row) => row.email.updatedAt.getTime();

/**
 * Brings one document in line with Postgres (the indexer job). Idempotent; duplicates, late jobs and
 * out-of-order jobs all converge because the latest row is read at run time.
 */
export async function indexEmail(deps: { db: Db; es: Client; index: string }, emailId: string): Promise<void> {
  const { db, es, index } = deps;
  const [row] = await loadRows(db, eq(emails.id, emailId));
  if (!row) {
    await es.delete({ index, id: emailId }, { ignore: [404] }); // rolled back or deleted
    return;
  }
  // Without this, a missing index would be auto-created by Elasticsearch with a guessed mapping.
  await ensureIndex(es, index);
  try {
    await es.index({ index, id: emailId, document: toDoc(row), version: versionOf(row), version_type: 'external_gte' });
  } catch (err) {
    if (!isStatus(err, 409)) throw err; // 409: a newer version is already there, which is the goal
  }
}

// ---- Backfill ---------------------------------------------------------------------------------------

/**
 * Rebuilds the index from Postgres in keyset pages. Uses the same external versions as live indexing, so it is
 * safe while the system runs (a newer live write wins). Documents of rows deleted from Postgres are only
 * removed by `recreate`.
 */
export async function backfill(
  deps: { db: Db; es: Client; index: string; logger: Logger },
  opts: { recreate?: boolean; force?: boolean } = {},
): Promise<{ indexed: number; errors: number }> {
  const { db, es, index, logger } = deps;
  if (opts.recreate) await recreateIndex(es, index, opts.force);
  else await ensureIndex(es, index);

  let last = '00000000-0000-0000-0000-000000000000';
  let indexed = 0;
  let errors = 0;
  for (;;) {
    const rows = await loadRows(db, gt(emails.id, last), CHUNK);
    if (!rows.length) break;
    const res = await es.bulk({
      operations: rows.flatMap((r) => [
        { index: { _index: index, _id: r.email.id, version: versionOf(r), version_type: 'external_gte' as const } },
        toDoc(r),
      ]),
    });
    for (const item of res.items) {
      const r = item.index;
      if (r?.error && r.status !== 409) {
        errors++;
        logger.warn({ id: r._id, status: r.status, reason: r.error.reason }, 'backfill item failed');
      } else indexed++;
    }
    last = rows[rows.length - 1]!.email.id;
  }
  await es.indices.refresh({ index });
  return { indexed, errors };
}

// ---- Search -----------------------------------------------------------------------------------------

export interface SearchParams {
  userId: string;
  q: string;
  status?: 'scheduled' | 'sent';
  limit: number;
  offset: number;
}

/**
 * The user's text is only ever the `query` value of a multi_match (never query-string syntax), and the
 * tenancy filter is always present, in filter context.
 */
export function buildSearchBody({ userId, q, status, limit, offset }: SearchParams) {
  const filter: object[] = [{ term: { user_id: userId } }];
  if (status) filter.push({ terms: { status: [...(status === 'scheduled' ? PENDING_STATUSES : DONE_STATUSES)] } });
  return {
    from: offset,
    size: limit,
    track_total_hits: MAX_SEARCH_HITS,
    _source: ['to_email', 'subject', 'status', 'scheduled_at', 'sent_at', 'error'],
    query: {
      bool: {
        filter,
        must: [
          {
            multi_match: {
              query: q,
              type: 'bool_prefix' as const,
              operator: 'and' as const,
              fields: ['to_email.text^3', 'subject^2', 'body'],
            },
          },
        ],
      },
    },
    sort: ['_score', { scheduled_at: 'desc' as const }],
  };
}

/** Structurally the same as `EmailSearchResponse` in packages/shared (core does not depend on shared). */
export interface SearchResult {
  items: Array<{
    id: string;
    toEmail: string;
    subject: string;
    status: EmailStatus;
    scheduledAt: string;
    sentAt: string | null;
    error: string | null;
  }>;
  total: number;
}

export async function searchEmails(es: Client, index: string, params: SearchParams): Promise<SearchResult> {
  // ignore_unavailable: nothing indexed yet (index missing) is an empty result, not an error.
  const res = await es.search<Partial<EmailDoc>>({ index, ignore_unavailable: true, ...buildSearchBody(params) });
  const total = typeof res.hits.total === 'number' ? res.hits.total : (res.hits.total?.value ?? 0);
  return {
    total: Math.min(total, MAX_SEARCH_HITS),
    items: res.hits.hits.map((h) => ({
      id: h._id!,
      toEmail: h._source!.to_email!,
      subject: h._source!.subject!,
      status: h._source!.status!,
      scheduledAt: h._source!.scheduled_at!,
      sentAt: h._source!.sent_at ?? null,
      error: h._source!.error ?? null,
    })),
  };
}
