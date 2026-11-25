import nodemailer, { type Transporter } from 'nodemailer';
import { decrypt } from './crypto.js';
import type { Sender } from './schema.js';

/**
 * - permanent: the server refused it (5xx) or the request itself is bad; never retry.
 * - retryable: we KNOW it was not accepted (4xx, or failed before DATA: DNS, connect, TLS); retry with backoff.
 * - uncertain: the connection died or timed out at an unknown point, so the server may have accepted it.
 *   Never retried (at-most-once, decision D5).
 * nodemailer reports a drop during DATA as ECONNECTION/CONN, the same as a drop before it, so anything
 * that is not clearly pre-DATA counts as uncertain.
 */
export type SmtpOutcome = 'permanent' | 'retryable' | 'uncertain';

const PRE_DATA_TIMEOUTS = new Set(['CONNECT_TIMEOUT', 'GREETING_TIMEOUT', 'UPGRADE_TIMEOUT']);
const PRE_CONNECT_SYSCALLS = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH']);
const LOCAL_ERRORS = new Set(['EAUTH', 'EENVELOPE', 'EMESSAGE', 'ESTREAM', 'EREQUIRETLS']);

export function classifySmtpError(err: unknown): SmtpOutcome {
  const e = (err ?? {}) as {
    responseCode?: number;
    code?: string;
    originalCode?: string;
    timeoutType?: string;
  };
  if (e.responseCode) return e.responseCode >= 500 ? 'permanent' : e.responseCode >= 400 ? 'retryable' : 'uncertain';
  if (e.timeoutType && PRE_DATA_TIMEOUTS.has(e.timeoutType)) return 'retryable';
  if ((e.originalCode && PRE_CONNECT_SYSCALLS.has(e.originalCode)) || e.code === 'EDNS' || e.code === 'ETLS') {
    return 'retryable';
  }
  if (e.code && LOCAL_ERRORS.has(e.code)) return 'permanent';
  return 'uncertain';
}

export interface MailJob {
  messageId: string;
  fromName: string;
  fromEmail: string;
  to: string;
  subject: string;
  html: string;
}

/**
 * One transporter per sender, credentials decrypted once per process.
 * Deliberately NOT pooled: nodemailer's pool silently re-queues a message when its connection closes
 * mid-send (maxRequeues, default 5), which would resend behind our back and break at-most-once (D5).
 * One connection per email is plenty at one email per MIN_SEND_INTERVAL_MS per sender.
 */
export function createMailer(encryptionKey: string) {
  const cache = new Map<string, Transporter>();
  const transporterFor = (s: Sender) => {
    let t = cache.get(s.id);
    if (!t) {
      t = nodemailer.createTransport({
        host: s.smtpHost,
        port: s.smtpPort,
        secure: s.smtpPort === 465,
        auth: { user: s.smtpUser, pass: decrypt(s.smtpPassEnc, encryptionKey) },
      });
      cache.set(s.id, t);
    }
    return t;
  };
  return {
    /** Resolves with the SMTP response and, for Ethereal, a preview URL. Rejects with the raw nodemailer error. */
    async send(sender: Sender, job: MailJob) {
      const info = await transporterFor(sender).sendMail({
        messageId: job.messageId,
        from: { name: job.fromName, address: job.fromEmail },
        to: job.to,
        subject: job.subject,
        html: job.html,
      });
      return { messageId: info.messageId, previewUrl: nodemailer.getTestMessageUrl(info) || undefined };
    },
    close() {
      for (const t of cache.values()) t.close();
      cache.clear();
    },
  };
}

export type Mailer = ReturnType<typeof createMailer>;
