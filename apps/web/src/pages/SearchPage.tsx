import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { EmailTab } from '@reachinbox/shared';
import { ApiError, describeError } from '../api/client';
import { useSearch } from '../api/hooks';
import { EmailTable, TableSkeleton } from '../components/EmailTable';
import { Button } from '../components/ui/Button';
import { EmptyState, ErrorState } from '../components/ui/Feedback';

const FILTERS: { value: EmailTab | undefined; label: string }[] = [
  { value: undefined, label: 'All' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'sent', label: 'Sent' },
];

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') ?? '').trim();
  const rawStatus = params.get('status');
  const status: EmailTab | undefined = rawStatus === 'scheduled' || rawStatus === 'sent' ? rawStatus : undefined;
  const search = useSearch(q, status);
  const items = useMemo(() => search.data?.pages.flatMap((p) => p.items) ?? [], [search.data]);
  const total = search.data?.pages[0]?.total ?? 0;
  const unavailable = search.error instanceof ApiError && search.error.status === 503;

  return (
    <section aria-labelledby="search-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h1 id="search-title" className="text-[28px] font-semibold">
          {q ? <>Results for &ldquo;{q}&rdquo;</> : 'Search'}
        </h1>
        {search.data && <p className="text-slate" aria-live="polite">{total >= 1000 ? 'More than 999 results' : `${total.toLocaleString()} ${total === 1 ? 'result' : 'results'}`}</p>}
      </div>

      <div role="group" aria-label="Filter by status" className="mt-4 flex gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            type="button"
            aria-pressed={status === f.value}
            onClick={() => {
              const next = new URLSearchParams(params);
              if (f.value) next.set('status', f.value);
              else next.delete('status');
              setParams(next, { replace: true });
            }}
            className={`h-9 rounded-full px-4 text-[14px] font-medium transition-colors ${
              status === f.value ? 'bg-spruce text-surface' : 'border border-line bg-surface hover:bg-mint'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {!q ? (
        <EmptyState title="Search your emails">Type an address, a subject or a word from the message. Press / anywhere to jump to the search box.</EmptyState>
      ) : search.isPending ? (
        <TableSkeleton rows={5} />
      ) : search.isError ? (
        <div className="mt-6">
          <ErrorState message={unavailable ? describeError(search.error) : 'Couldn’t run that search.'} onRetry={() => void search.refetch()} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState title={`No emails match “${q}”`}>
          Check the spelling, or try part of an address. New emails can take a few seconds to become searchable.
        </EmptyState>
      ) : (
        <>
          <EmailTable items={items} time="mixed" groupByDay={false} />
          {search.hasNextPage && (
            <div className="flex justify-center py-8">
              <Button variant="secondary" loading={search.isFetchingNextPage} onClick={() => void search.fetchNextPage()}>
                Show more
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
