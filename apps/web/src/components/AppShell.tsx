import { CheckCheck, Clock3, PenLine } from 'lucide-react';
import { NavLink, Navigate, Outlet } from 'react-router';
import type { ReactNode } from 'react';
import { ApiError } from '../api/client';
import { useCounts, useMe } from '../api/hooks';
import { TopBar } from './TopBar';
import { ButtonLink } from './ui/Button';
import { Skeleton } from './ui/Feedback';
import { Logo } from './ui/Logo';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center justify-between gap-3 rounded-full px-4 py-2.5 text-[15px] font-medium transition-colors ${
    isActive ? 'bg-mint text-pine' : 'text-spruce hover:bg-mint/60'
  }`;

function NavItem({ to, icon, label, count }: { to: string; icon: ReactNode; label: string; count: number | undefined }) {
  return (
    <NavLink to={to} className={navClass}>
      <span className="flex items-center gap-3">
        {icon}
        {label}
      </span>
      {/* Tabular figures keep the count from jittering when it ticks. */}
      {count !== undefined && <span className="text-[13px] tabular-nums text-slate" aria-label={`${count} emails`}>{count.toLocaleString()}</span>}
    </NavLink>
  );
}

export function AppShell() {
  const me = useMe();
  const counts = useCounts();

  if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/login" replace />;
  if (me.isPending) {
    return (
      <div className="grid min-h-dvh place-items-center" role="status" aria-label="Loading">
        <Skeleton className="h-8 w-40" />
      </div>
    );
  }
  if (!me.data) {
    return (
      <div className="grid min-h-dvh place-items-center p-8 text-center">
        <div>
          <p className="text-xl font-semibold">Can&rsquo;t load your account</p>
          <p className="mt-2 text-slate">The server didn&rsquo;t answer. Check that it&rsquo;s running, then try again.</p>
          <button className="mt-4 rounded-full border border-line bg-surface px-5 py-2 font-medium hover:bg-mint" onClick={() => void me.refetch()}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[250px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r border-line px-4 py-6 md:flex">
        <div className="px-2">
          <Logo />
        </div>
        <ButtonLink to="/compose" className="w-full">
          <PenLine className="size-4" aria-hidden />
          Compose
        </ButtonLink>
        <nav aria-label="Mailbox" className="flex flex-col gap-1">
          <NavItem to="/scheduled" icon={<Clock3 className="size-[18px]" aria-hidden />} label="Scheduled" count={counts.data?.scheduled} />
          <NavItem to="/sent" icon={<CheckCheck className="size-[18px]" aria-hidden />} label="Sent" count={counts.data?.sent} />
        </nav>
      </aside>

      <div className="flex min-w-0 flex-col pb-20 md:pb-0">
        <TopBar me={me.data} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </main>
      </div>

      <nav aria-label="Mailbox" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-line bg-surface md:hidden">
        {[
          { to: '/scheduled', label: 'Scheduled', Icon: Clock3, count: counts.data?.scheduled },
          { to: '/sent', label: 'Sent', Icon: CheckCheck, count: counts.data?.sent },
          { to: '/compose', label: 'Compose', Icon: PenLine, count: undefined },
        ].map(({ to, label, Icon, count }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2.5 text-[12px] font-medium ${isActive ? 'text-pine' : 'text-slate'}`}
          >
            <Icon className="size-5" aria-hidden />
            {label}
            {count !== undefined && <span className="sr-only">{count} emails</span>}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
