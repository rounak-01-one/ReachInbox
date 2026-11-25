import { useState } from 'react';
import { ArrowLeft, Check, Copy } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import type { EmailDetail } from '@reachinbox/shared';
import { ApiError, describeError } from '../api/client';
import { useEmail } from '../api/hooks';
import { ButtonLink } from '../components/ui/Button';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback';
import { StatusPill } from '../components/ui/StatusPill';
import { formatDateTime } from '../lib/format';
import { describeFailure } from '../lib/status';

function Timeline({ email }: { email: EmailDetail }) {
  const done = email.status === 'sent' || email.status === 'failed';
  const steps = [
    { label: 'Scheduled for', value: formatDateTime(email.scheduledAt), state: 'done' },
    {
      label: email.status === 'failed' ? 'Failed' : 'Sent',
      value: done && email.sentAt ? formatDateTime(email.sentAt) : 'Not yet',
      state: done ? (email.status === 'failed' ? 'failed' : 'done') : 'todo',
    },
  ] as const;
  return (
    <ol className="flex flex-col gap-4 border-l border-line pl-5">
      {steps.map((s) => (
        <li key={s.label} className="relative">
          <span
            aria-hidden
            className={`absolute -left-[26px] top-1.5 size-2.5 rounded-full ${s.state === 'done' ? 'bg-signal' : s.state === 'failed' ? 'bg-brick' : 'border-2 border-line bg-paper'}`}
          />
          <p className="text-[13px] text-slate">{s.label}</p>
          <p className="font-medium">{s.value}</p>
        </li>
      ))}
    </ol>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label="Copy message id"
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          },
          () => toast.error('Couldn’t copy. Select the id and copy it by hand.'),
        );
      }}
      className="grid size-7 place-items-center rounded-full text-slate hover:bg-mint"
    >
      {copied ? <Check className="size-4 text-pine" aria-hidden /> : <Copy className="size-4" aria-hidden />}
    </button>
  );
}

export function DetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const q = useEmail(id);
  const back = (
    <button type="button" onClick={() => void navigate(-1)} className="mb-5 inline-flex items-center gap-2 rounded-full py-1 pr-3 text-slate hover:text-spruce">
      <ArrowLeft className="size-4" aria-hidden />
      Back
    </button>
  );

  if (q.isPending) {
    return (
      <div role="status" aria-label="Loading email">
        {back}
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="mt-6 h-40 w-full" />
      </div>
    );
  }
  if (q.error instanceof ApiError && q.error.status === 404) {
    return (
      <div>
        {back}
        <EmptyState title="Email not found" action={<ButtonLink to="/scheduled" variant="secondary">Go to Scheduled</ButtonLink>}>
          This email doesn&rsquo;t exist or isn&rsquo;t yours.
        </EmptyState>
      </div>
    );
  }
  if (q.isError) {
    return (
      <div>
        {back}
        <ErrorState message={describeError(q.error, 'Couldn’t load this email.')} onRetry={() => void q.refetch()} />
      </div>
    );
  }

  const e = q.data;
  return (
    <article>
      {back}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 break-words text-[28px] font-semibold leading-tight">{e.subject}</h1>
        <StatusPill status={e.status} />
      </div>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_280px]">
        <div className="order-2 min-w-0 lg:order-1">
          <dl className="grid grid-cols-[4.5rem_1fr] gap-y-2 text-[15px]">
            <dt className="text-slate">From</dt>
            <dd className="break-all">{e.senderEmail}</dd>
            <dt className="text-slate">To</dt>
            <dd className="break-all">{e.toEmail}</dd>
          </dl>
          {/* The body is sanitised by the server and rendered in a script-less, origin-less sandbox anyway. */}
          <iframe
            title="Message body"
            sandbox=""
            srcDoc={`<base target="_blank"><style>body{font:15px/1.6 system-ui,sans-serif;color:#14302a;margin:0;padding:4px}a{color:#0b7a3e}</style>${e.bodyHtml}`}
            className="mt-6 h-96 w-full rounded-panel border border-line bg-surface"
          />
        </div>

        <aside className="order-1 flex flex-col gap-6 lg:order-2">
          <Timeline email={e} />
          <dl className="grid gap-4 text-[14px]">
            <div>
              <dt className="text-[13px] text-slate">Attempts</dt>
              <dd className="font-medium">{e.attempts}</dd>
            </div>
            {e.messageId && (
              <div>
                <dt className="text-[13px] text-slate">Message id</dt>
                <dd className="flex items-center gap-1 break-all font-medium">
                  {e.messageId}
                  <CopyButton text={e.messageId} />
                </dd>
              </div>
            )}
          </dl>
          {e.status === 'failed' && (
            <p role="note" className="rounded-input bg-brick-wash px-4 py-3 text-[14px] text-brick">
              {describeFailure(e.error)}
            </p>
          )}
          <Link to="/compose" className="text-[14px] font-medium text-pine underline underline-offset-4">
            Compose a new campaign
          </Link>
        </aside>
      </div>
    </article>
  );
}
