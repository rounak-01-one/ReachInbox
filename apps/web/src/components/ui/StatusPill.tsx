import type { EmailStatusValue } from '@reachinbox/shared';
import { STATUS, type Tone } from '../../lib/status';

const tones: Record<Tone, string> = {
  amber: 'bg-amber-wash text-amber',
  green: 'bg-mint text-pine',
  brick: 'bg-brick-wash text-brick',
  neutral: 'bg-paper text-slate border border-line',
};

/** Status is always icon + word, never colour alone. */
export function StatusPill({ status, className = '' }: { status: EmailStatusValue; className?: string }) {
  const { label, tone, icon: Icon } = STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-medium ${tones[tone]} ${className}`}>
      <Icon className={`size-3.5 ${status === 'sending' ? 'animate-spin' : ''}`} aria-hidden />
      {label}
    </span>
  );
}
