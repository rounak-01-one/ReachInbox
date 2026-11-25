import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { EmailListItem } from '@reachinbox/shared';
import { dayLabel, formatDateTime, formatWhen, untilLabel } from '../lib/format';
import { describeFailure } from '../lib/status';
import { useNow } from '../lib/useNow';
import { StatusPill } from './ui/StatusPill';
import { Skeleton } from './ui/Feedback';

/** Which timestamp the third column shows; `mixed` (search) uses the sent time once there is one. */
export type TimeColumn = 'scheduled' | 'sent' | 'mixed';

function StatusCell({ item }: { item: EmailListItem }) {
  const now = useNow();
  const at = new Date(item.scheduledAt).getTime();
  const until = item.status === 'scheduled' || item.status === 'rate_limited' ? untilLabel(at, now) : null;
  const note =
    item.status === 'failed' ? describeFailure(item.error)
    : item.status === 'rate_limited' ? `Resumes ${formatWhen(at)}`
    : null;
  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-2">
        <StatusPill status={item.status} />
        {until && <span className="text-[13px] tabular-nums text-slate">{until}</span>}
      </div>
      {note && <span className="max-w-64 text-[12.5px] leading-snug text-slate">{note}</span>}
    </div>
  );
}

const grid = 'md:grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_9.5rem_14rem] md:items-center md:gap-4';
const head = 'px-3 py-2.5 text-left text-[13px] font-medium text-slate';

/**
 * One table for Scheduled, Sent and Search. `time` picks which timestamp the third column shows.
 * `groupByDay` inserts a day row ("Today", "Tomorrow") when the day changes.
 */
export function EmailTable({
  items,
  time,
  groupByDay = true,
  highlightRange,
}: {
  items: EmailListItem[];
  time: TimeColumn;
  groupByDay?: boolean;
  /** Rows scheduled inside this [from, to] window flash once (a campaign was just created). */
  highlightRange?: [number, number] | undefined;
}) {
  const stamp = (i: EmailListItem) => (time === 'scheduled' ? i.scheduledAt : (i.sentAt ?? i.scheduledAt));
  let lastDay = '';
  return (
    <table className="w-full border-collapse text-[14px]">
      <thead className="sticky top-16 z-10 bg-paper max-md:sr-only">
        <tr className={`${grid} border-b border-line`}>
          <th scope="col" className={head}>Recipient</th>
          <th scope="col" className={head}>Subject</th>
          <th scope="col" className={head}>{time === 'sent' ? 'Sent at' : time === 'mixed' ? 'Time' : 'Sends at'}</th>
          <th scope="col" className={head}>Status</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => {
          const ms = new Date(stamp(item)).getTime();
          const day = groupByDay ? dayLabel(ms) : '';
          const header = groupByDay && day !== lastDay;
          lastDay = day;
          return (
            <Fragment key={item.id}>
              {header && (
                <tr>
                  <th colSpan={4} scope="colgroup" className="px-3 pb-1.5 pt-6 text-left text-[13px] font-semibold text-spruce">
                    {day}
                  </th>
                </tr>
              )}
              <tr
                className={`${grid} relative border-b border-line/70 transition-colors hover:bg-mint/50 max-md:flex max-md:flex-col max-md:gap-1 max-md:py-3 ${
                  highlightRange && ms >= highlightRange[0] && ms <= highlightRange[1] ? 'animate-row-in' : ''
                }`}
              >
                <td className="min-w-0 px-3 py-3 max-md:py-0">
                  {/* The link's pseudo-element stretches over the whole row, so the row is one click target. */}
                  <Link to={`/emails/${item.id}`} className="block truncate font-medium after:absolute after:inset-0 after:content-['']">
                    {item.toEmail}
                  </Link>
                </td>
                <td className="min-w-0 px-3 py-3 text-slate max-md:py-0">
                  <span className="block truncate" title={item.subject}>{item.subject}</span>
                </td>
                <td className="px-3 py-3 tabular-nums text-slate max-md:py-0" title={formatDateTime(stamp(item))}>
                  {formatWhen(ms)}
                </td>
                <td className="px-3 py-3 max-md:py-0">
                  <StatusCell item={item} />
                </td>
              </tr>
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

/** Skeleton rows with the same grid as real rows, so nothing shifts when data arrives. */
export function TableSkeleton({ rows = 8 }: { rows?: number }): ReactNode {
  return (
    <div role="status" aria-label="Loading emails" className="mt-4 flex flex-col">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`${grid} border-b border-line/70 px-3 py-4 max-md:flex max-md:flex-col max-md:gap-2`}>
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-6 w-28 rounded-full" />
        </div>
      ))}
    </div>
  );
}
