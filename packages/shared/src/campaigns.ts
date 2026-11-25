import { z } from 'zod';

export const MAX_DELAY_SECONDS = 3600;
const ONE_YEAR_MS = 365 * 24 * 3600 * 1000;

export const emailOk = (s: string) => z.email().safeParse(s).success;

/** Trim, lowercase, de-duplicate (input order kept), then reject if any address is invalid. */
export const recipientsSchema = (max: number) =>
  z
    .array(z.string().max(320))
    .min(1)
    .max(max)
    .transform((list) => [...new Set(list.map((s) => s.trim().toLowerCase()))])
    .superRefine((list, ctx) => {
      const bad = list.filter((e) => !emailOk(e));
      if (bad.length) ctx.addIssue({ code: 'custom', message: `invalid recipients: ${bad.slice(0, 10).join(', ')}` });
    });

export const createCampaignSchema = (maxRecipients: number) =>
  z.object({
    senderId: z.uuid(),
    subject: z.string().trim().min(1).max(200),
    bodyHtml: z.string().min(1).max(100_000),
    recipients: recipientsSchema(maxRecipients),
    startAt: z.iso
      .datetime({ offset: true })
      .transform((s) => new Date(s))
      .refine((d) => d.getTime() <= Date.now() + ONE_YEAR_MS, 'startAt is more than 1 year ahead'),
    delaySeconds: z.number().int().min(0).max(MAX_DELAY_SECONDS).default(0),
    hourlyLimit: z.number().int().min(1).max(10_000).optional(),
  });
export type CreateCampaignInput = z.output<ReturnType<typeof createCampaignSchema>>;

// Response contracts (dates are ISO strings on the wire).
export interface SenderItem {
  id: string;
  label: string;
  email: string;
}

export interface CampaignCreated {
  campaignId: string;
  total: number;
  firstScheduledAt: string;
  lastScheduledAt: string;
}

export type EmailStatusValue = 'scheduled' | 'sending' | 'sent' | 'failed' | 'rate_limited';
export type EmailTab = 'scheduled' | 'sent';

export interface EmailListItem {
  id: string;
  toEmail: string;
  subject: string;
  status: EmailStatusValue;
  scheduledAt: string;
  sentAt: string | null;
  error: string | null;
}

export interface EmailListResponse {
  items: EmailListItem[];
  nextCursor: string | null;
}

export interface EmailSearchResponse {
  items: EmailListItem[];
  /** Hit count, capped at 1000. */
  total: number;
}

export interface EmailCounts {
  scheduled: number;
  sent: number;
}

export interface EmailDetail extends EmailListItem {
  bodyHtml: string;
  senderEmail: string;
  attempts: number;
  messageId: string | null;
  campaignId: string;
}
