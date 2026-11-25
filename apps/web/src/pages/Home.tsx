import { useEffect } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';

const slackErrors: Record<string, string> = {
  denied: 'Slack access was cancelled. Nothing was connected.',
  invalid_state: 'That Slack link expired. Press Connect Slack to try again.',
  exchange_failed: 'Slack didn’t finish connecting. Try again.',
  no_webhook: 'Slack didn’t give us a channel to post to. Pick a channel when you connect.',
};

/** `/` : lands here after Google login and after the Slack OAuth round trip, then moves on to Scheduled. */
export function Home() {
  const [params] = useSearchParams();
  const qc = useQueryClient();
  const slack = params.get('slack');

  useEffect(() => {
    if (!slack) return;
    if (slack === 'connected') toast.success('Slack connected. We’ll post there when a sender reaches its hourly limit.', { id: 'slack-result' });
    else toast.error(slackErrors[params.get('reason') ?? ''] ?? 'Couldn’t connect Slack. Try again.', { id: 'slack-result' });
    void qc.invalidateQueries({ queryKey: ['slack'] });
  }, [slack, params, qc]);

  return <Navigate to="/scheduled" replace />;
}
