import { Hash, LogOut, BellRing as SlackIcon, Unplug } from 'lucide-react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { MeResponse } from '@reachinbox/shared';
import { describeError } from '../api/client';
import { useDisconnectSlack, useLogout, useSlack } from '../api/hooks';
import { SearchBox } from './SearchBox';
import { Avatar } from './ui/Avatar';
import { Menu, MenuItem, MenuLabel, MenuSeparator } from './ui/Menu';

function SlackChip() {
  const { data } = useSlack();
  // 503 slack_not_configured (or any error): nothing to connect, so no chip.
  if (!data) return null;
  const cls = 'hidden h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-[14px] font-medium hover:bg-mint sm:inline-flex';
  return data.connected ? (
    <span className={cls.replace('hover:bg-mint', '')} title={data.teamName ? `Connected to ${data.teamName}` : 'Slack connected'}>
      <SlackIcon className="size-4 text-pine" aria-hidden />
      <Hash className="-mr-1 size-3.5 text-slate" aria-hidden />
      {data.channel?.replace(/^#/, '')}
    </span>
  ) : (
    <a href="/api/integrations/slack/connect" className={cls} title={'We’ll post to the channel you pick when a sender reaches its hourly limit.'}>
      <SlackIcon className="size-4" aria-hidden />
      Connect Slack
    </a>
  );
}

export function TopBar({ me }: { me: MeResponse }) {
  const navigate = useNavigate();
  const logout = useLogout();
  const slack = useSlack();
  const disconnect = useDisconnectSlack();

  return (
    <header className="flex h-16 items-center gap-3 border-b border-line bg-paper/90 px-4 backdrop-blur md:px-8">
      <SearchBox />
      <div className="ml-auto flex items-center gap-2">
        <SlackChip />
        <Menu
          label={`Account menu for ${me.name}`}
          trigger={
            <>
              <Avatar name={me.name} url={me.avatarUrl} size={34} />
              <span className="hidden max-w-40 truncate text-[14px] font-medium md:block">{me.name}</span>
            </>
          }
        >
          <MenuLabel>
            <p className="font-semibold">{me.name}</p>
            <p className="text-[13px] text-slate">{me.email}</p>
          </MenuLabel>
          <MenuSeparator />
          {slack.data?.connected && (
            <MenuItem
              onSelect={() =>
                disconnect.mutate(undefined, {
                  onSuccess: () => toast.success('Slack disconnected'),
                  onError: (e) => toast.error(describeError(e, 'Couldn’t disconnect Slack. Try again.')),
                })
              }
            >
              <Unplug className="size-4" aria-hidden />
              Disconnect Slack
            </MenuItem>
          )}
          <MenuItem
            onSelect={() =>
              logout.mutate(undefined, {
                onSuccess: () => void navigate('/login', { replace: true }),
                onError: (e) => toast.error(describeError(e, 'Couldn’t log out. Try again.')),
              })
            }
          >
            <LogOut className="size-4" aria-hidden />
            Log out
          </MenuItem>
        </Menu>
      </div>
    </header>
  );
}
