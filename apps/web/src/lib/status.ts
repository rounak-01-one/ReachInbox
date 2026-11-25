import { CheckCircle2, Clock3, Loader2, PauseCircle, XCircle, type LucideIcon } from 'lucide-react';
import type { EmailStatusValue } from '@reachinbox/shared';

export type Tone = 'amber' | 'green' | 'brick' | 'neutral';

export interface StatusInfo {
  label: string;
  tone: Tone;
  icon: LucideIcon;
}

export const STATUS: Record<EmailStatusValue, StatusInfo> = {
  scheduled: { label: 'Scheduled', tone: 'amber', icon: Clock3 },
  sending: { label: 'Sending', tone: 'neutral', icon: Loader2 },
  rate_limited: { label: 'Waiting for next hour', tone: 'amber', icon: PauseCircle },
  sent: { label: 'Sent', tone: 'green', icon: CheckCircle2 },
  failed: { label: 'Failed', tone: 'brick', icon: XCircle },
};

/** Plain-language reason for a failed email. The server stores `uncertain_delivery` for a crash between SMTP and the DB. */
export function describeFailure(error: string | null): string {
  if (!error) return 'The email could not be sent.';
  if (error.includes('uncertain_delivery')) return 'Delivery unconfirmed. Not resent, to avoid sending a duplicate.';
  return error;
}
