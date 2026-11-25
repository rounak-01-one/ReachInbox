import type { Plan } from '@reachinbox/shared';
import { everyLabel, dayLabel, formatTime, formatTimeRange } from '../lib/format';
import { DotTime } from './ui/DotTime';

const MAX_LANES = 6;

/**
 * The live schedule preview: when the first and last email go out, and how the hourly cap spreads them.
 * Computed by planSchedule from the same rules the worker applies. Always labelled an estimate.
 */
export function SendRunway({
  plan,
  count,
  spacingSeconds,
  cap,
  nowMs,
  settled,
}: {
  plan: Plan | null;
  count: number;
  spacingSeconds: number;
  cap: number;
  nowMs: number;
  /** True once Schedule succeeded: bars take their final fill (the one orchestrated moment). */
  settled: boolean;
}) {
  if (!plan || count === 0) {
    return (
      <section aria-label="Send runway" className="rounded-panel border border-dashed border-line bg-surface/60 p-6">
        <h2 className="text-[16px] font-semibold">Send runway</h2>
        <p className="mt-2 max-w-xs leading-relaxed text-slate">Add recipients and pick a start time. You&rsquo;ll see exactly when each email goes out before you schedule anything.</p>
        <p className="mt-6 font-dot text-[44px] font-bold leading-none text-line" aria-hidden>--:--</p>
      </section>
    );
  }

  const first = plan.slots[0]!;
  const last = plan.slots[plan.slots.length - 1]!;
  const lanes = plan.lanes.slice(0, MAX_LANES);
  const hidden = plan.lanes.length - lanes.length;
  const spread = last - first;

  return (
    <section aria-label="Send runway" className="rounded-panel border border-line bg-surface p-6 shadow-lift">
      <h2 className="text-[16px] font-semibold">Send runway</h2>

      <div className="mt-4 flex items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-slate">First email</p>
          <DotTime ms={first} className="text-[40px]" />
          <p className="mt-1 text-[13px] text-slate">{dayLabel(first, nowMs)}</p>
        </div>
        <div className="text-right">
          <p className="text-[13px] text-slate">Last email</p>
          <DotTime ms={last} className="text-[40px] text-pine" />
          <p className="mt-1 text-[13px] text-slate">{dayLabel(last, nowMs)}</p>
        </div>
      </div>

      <p className="mt-4 text-[14px] leading-relaxed text-slate" aria-live="polite">
        {count.toLocaleString()} {count === 1 ? 'email' : 'emails'}, one every {everyLabel(spacingSeconds)}, at most {cap.toLocaleString()} an hour
        {spread > 0 && <>, spread over {spread >= 3_600_000 ? `${(spread / 3_600_000).toFixed(spread >= 36_000_000 ? 0 : 1)} h` : `${Math.max(1, Math.round(spread / 60_000))} min`}</>}.
      </p>

      <ul className="mt-5 flex flex-col gap-2.5" aria-label="Emails per hour">
        {lanes.map((l) => {
          const full = l.count >= l.cap;
          return (
            <li key={l.hourStartUtc} className="grid grid-cols-[8.5rem_1fr_3rem] tabular-nums items-center gap-3 text-[13px]">
              <span className="truncate text-slate">{l.firstMs === l.lastMs ? formatTime(l.firstMs) : formatTimeRange(l.firstMs, l.lastMs)}</span>
              <span className="h-2.5 overflow-hidden rounded-full bg-paper" aria-hidden>
                <span
                  className={`block h-full origin-left rounded-full transition-[width] duration-500 ease-out ${full ? 'bg-pine' : 'bg-signal'} ${settled ? 'animate-[grow_0.8s_ease-out]' : ''}`}
                  style={{ width: `${Math.max(3, Math.round((l.count / l.cap) * 100))}%` }}
                />
              </span>
              <span className="text-right font-medium">{l.count.toLocaleString()}</span>
            </li>
          );
        })}
        {hidden > 0 && <li className="text-[13px] text-slate">+ {hidden} more {hidden === 1 ? 'hour' : 'hours'}</li>}
      </ul>

      {plan.lanes.length > 1 && (
        <p className="mt-4 text-[13px] text-pine">The hourly limit holds: extra emails move to the next hour, in order.</p>
      )}
      <p className="mt-3 text-[12.5px] leading-snug text-slate">Estimate. Other mail already waiting on this sender can push times later.</p>
    </section>
  );
}
