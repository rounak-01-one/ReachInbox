import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CampaignCreated,
  EmailCounts,
  EmailDetail,
  EmailListResponse,
  EmailSearchResponse,
  EmailTab,
  LimitsResponse,
  MeResponse,
  SenderItem,
} from '@reachinbox/shared';
import { ApiError, api } from './client';

/** Lists and counts refresh while the tab is visible (TanStack pauses interval refetch in hidden tabs). */
export const POLL_MS = 5000;
export const SEARCH_PAGE = 20;

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<MeResponse>('/api/me'), retry: false, staleTime: 60_000 });

export const useCounts = () =>
  useQuery({ queryKey: ['counts'], queryFn: () => api<EmailCounts>('/api/emails/counts'), refetchInterval: POLL_MS });

export const useEmailList = (tab: EmailTab) =>
  useInfiniteQuery({
    queryKey: ['emails', tab],
    queryFn: ({ pageParam }) => api<EmailListResponse>(`/api/emails?status=${tab}&limit=50${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: POLL_MS,
  });

export const useEmail = (id: string) =>
  useQuery({
    queryKey: ['email', id],
    queryFn: () => api<EmailDetail>(`/api/emails/${id}`),
    retry: (n, err) => !(err instanceof ApiError && err.status === 404) && n < 2,
    // Pending emails change state on their own.
    refetchInterval: (q) => (q.state.data && ['sent', 'failed'].includes(q.state.data.status) ? false : POLL_MS),
  });

export const useSearch = (q: string, status: EmailTab | undefined) =>
  useInfiniteQuery({
    queryKey: ['search', q, status ?? 'all'],
    queryFn: ({ pageParam }) =>
      api<EmailSearchResponse>(`/api/emails/search?q=${encodeURIComponent(q)}${status ? `&status=${status}` : ''}&limit=${SEARCH_PAGE}&offset=${pageParam}`),
    initialPageParam: 0,
    // The API answers offsets up to 950 (a 1000-hit window).
    getNextPageParam: (last, pages) => {
      const next = pages.length * SEARCH_PAGE;
      return next < last.total && next <= 950 ? next : undefined;
    },
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
  });

export const useSenders = () => useQuery({ queryKey: ['senders'], queryFn: () => api<SenderItem[]>('/api/senders'), staleTime: 300_000 });
export const useLimits = () => useQuery({ queryKey: ['limits'], queryFn: () => api<LimitsResponse>('/api/limits'), staleTime: 300_000 });

export interface SlackStatus {
  connected: boolean;
  channel?: string;
  teamName?: string;
}
export const useSlack = () =>
  useQuery({
    queryKey: ['slack'],
    queryFn: () => api<SlackStatus>('/api/integrations/slack'),
    // 503 slack_not_configured: the chip hides itself, so do not retry it.
    retry: false,
    staleTime: 60_000,
  });

export const useDisconnectSlack = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/api/integrations/slack', { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['slack'] }),
  });
};

export const useCreateCampaign = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, key }: { body: Record<string, unknown>; key: string }) =>
      api<CampaignCreated>('/api/campaigns', { method: 'POST', json: body, idempotencyKey: key }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['emails'] });
      void qc.invalidateQueries({ queryKey: ['counts'] });
    },
  });
};

export const useLogout = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/api/auth/logout', { method: 'POST' }),
    onSuccess: () => qc.clear(),
  });
};
