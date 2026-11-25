import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

// Identity is google_sub (emails can change), so email is deliberately not unique.
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  googleSub: text('google_sub').notNull().unique(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  avatarUrl: text('avatar_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;

// A shared pool of SMTP accounts (Ethereal in dev). The password is AES-GCM encrypted.
export const senders = pgTable('senders', {
  id: uuid('id').primaryKey().defaultRandom(),
  label: text('label').notNull(),
  email: text('email').notNull().unique(),
  smtpHost: text('smtp_host').notNull(),
  smtpPort: integer('smtp_port').notNull(),
  smtpUser: text('smtp_user').notNull(),
  smtpPassEnc: text('smtp_pass_enc').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Sender = typeof senders.$inferSelect;

export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => senders.id),
    subject: text('subject').notNull(),
    bodyHtml: text('body_html').notNull(),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    delaySeconds: integer('delay_seconds').notNull(),
    hourlyLimit: integer('hourly_limit'),
    totalCount: integer('total_count').notNull(),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // NULL keys are distinct, so campaigns created without a key are unaffected.
    unique('campaigns_user_idempotency_key_unique').on(t.userId, t.idempotencyKey),
    index('campaigns_sender_id_idx').on(t.senderId),
  ],
);

export type Campaign = typeof campaigns.$inferSelect;

export const EMAIL_STATUSES = ['scheduled', 'sending', 'sent', 'failed', 'rate_limited'] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

/** Statuses shown on the Scheduled tab; everything else terminal is on the Sent tab. */
export const PENDING_STATUSES = ['scheduled', 'rate_limited', 'sending'] as const;
export const DONE_STATUSES = ['sent', 'failed'] as const;

export const emails = pgTable(
  'emails',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toEmail: text('to_email').notNull(),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    status: text('status').$type<EmailStatus>().notNull().default('scheduled'),
    attempts: integer('attempts').notNull().default(0),
    // Time of the final outcome: set for both `sent` and `failed`.
    sentAt: timestamp('sent_at', { withTimezone: true }),
    messageId: text('message_id'),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'emails_status_check',
      sql`${t.status} in ('scheduled', 'sending', 'sent', 'failed', 'rate_limited')`,
    ),
    unique('emails_campaign_to_unique').on(t.campaignId, t.toEmail),
    // Scheduled tab and counts.
    index('emails_user_status_scheduled_idx').on(t.userId, t.status, t.scheduledAt, t.id),
    // Sent tab.
    index('emails_user_sent_idx')
      .on(t.userId, t.sentAt.desc(), t.id.desc())
      .where(sql`${t.status} in ('sent', 'failed')`),
    // Boot reconciliation.
    index('emails_pending_idx')
      .on(t.id)
      .where(sql`${t.status} in ('scheduled', 'rate_limited', 'sending')`),
  ],
);

export type EmailRow = typeof emails.$inferSelect;

// One Slack connection per user. The webhook URL is a secret: AES-GCM encrypted, never returned or logged.
export const slackInstallations = pgTable('slack_installations', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  teamId: text('team_id').notNull(),
  teamName: text('team_name'),
  channel: text('channel').notNull(),
  webhookUrlEnc: text('webhook_url_enc').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
