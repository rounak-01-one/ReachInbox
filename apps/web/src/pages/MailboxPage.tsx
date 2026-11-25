import { useMemo } from 'react';
import { useLocation } from 'react-router';
import type { EmailTab } from '@reachinbox/shared';
import { describeError } from '../api/client';
import { useCounts, useEmailList } from '../api/hooks';
import { EmailTable, TableSkeleton } from '../components/EmailTable';
import { ButtonLink, Button } from '../components/ui/Button';
import { EmptyState, ErrorState } from '../components/ui/Feedback';

const copy: Record<EmailTab, { title: string; empty: string; emptyBody: string; summary: (n: number) => string }> = {
  scheduled: {
    title: 'Scheduled',
    empty: 'Nothing queued',
    emptyBody: 'Compose a campaign and each email shows up here with the time it will go out.',
    summary: (n) => `${n.toLocaleString()} queued`,
  },
  sent: {
    title: 'Sent',
    empty: 'Nothing sent yet',
    emptyBody: 'Sent and failed emails appear here.',
    summary: (n) => `${n.toLocaleString()} sent or failed`,
  },
};

export function MailboxPage({ tab }: { tab: EmailTab }) {
  const list = useEmailList(tab);
  const counts = useCounts();
  const location = useLocation();
  const c = copy[tab];
  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data]);
  const range = (location.state as { justScheduled?: [number, number] } | null)?.justScheduled;

  return (
    <section aria-labelledby="mailbox-title">
      <div className="flex items-baseline justify-between gap-4">
        <h1 id="mailbox-title" className="text-[28px] font-semibold">{c.title}</h1>
        {counts.data && <p className="text-slate">{c.summary(counts.data[tab])}</p>}
      </div>

      {list.isPending ? (
        <TableSkeleton />
      ) : list.isError && !list.data ? (
        <div className="mt-6">
          <ErrorState message={describeError(list.error, 'Couldn’t load your emails.')} onRetry={() => void list.refetch()} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title={c.empty}
          action={tab === 'scheduled' ? <ButtonLink to="/compose">Compose a campaign</ButtonLink> : undefined}
        >
          {c.emptyBody}
        </EmptyState>
      ) : (
        <>
          {/* Background refetch failed: keep the last data on screen and say so. */}
          {list.isError && (
            <div className="mt-4">
              <ErrorState message={'Couldn’t refresh. Showing the last results.'} onRetry={() => void list.refetch()} />
            </div>
          )}
          <EmailTable items={items} time={tab} highlightRange={range} />
          {list.hasNextPage && (
            <div className="flex justify-center py-8">
              <Button variant="secondary" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
