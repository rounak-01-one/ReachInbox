import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import { useBlocker, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { createCampaignSchema, planSchedule } from '@reachinbox/shared';
import { ApiError } from '../api/client';
import { useCreateCampaign, useLimits, useSenders } from '../api/hooks';
import { RecipientsField } from '../components/RecipientsField';
import { RichEditor } from '../components/RichEditor';
import { SendRunway } from '../components/SendRunway';
import { resolveStart, StartPicker, type StartChoice } from '../components/StartPicker';
import { Button } from '../components/ui/Button';
import { ErrorState, Skeleton } from '../components/ui/Feedback';
import { Field, Input, Select } from '../components/ui/Field';
import { formatWhen } from '../lib/format';
import { useNow } from '../lib/useNow';

type Errors = Partial<Record<'senderId' | 'recipients' | 'subject' | 'bodyHtml' | 'delaySeconds' | 'hourlyLimit' | 'startAt', string>>;

const FIELDS = ['senderId', 'recipients', 'subject', 'bodyHtml', 'delaySeconds', 'hourlyLimit', 'startAt'] as const;

export function ComposePage() {
  const limits = useLimits();
  const senders = useSenders();
  if (limits.isError || senders.isError) {
    return (
      <div>
        <h1 className="mb-6 text-[28px] font-semibold">Compose</h1>
        <ErrorState
          message={'Couldn’t load the sending limits. Nothing is guessed, so the form stays closed.'}
          onRetry={() => {
            void limits.refetch();
            void senders.refetch();
          }}
        />
      </div>
    );
  }
  if (!limits.data || !senders.data) {
    return (
      <div role="status" aria-label="Loading form">
        <h1 className="mb-6 text-[28px] font-semibold">Compose</h1>
        <Skeleton className="h-11 w-full max-w-2xl" />
        <Skeleton className="mt-4 h-11 w-full max-w-2xl" />
        <Skeleton className="mt-4 h-64 w-full max-w-2xl" />
      </div>
    );
  }
  return <ComposeForm limits={limits.data} senders={senders.data} />;
}

function ComposeForm({ limits, senders }: { limits: NonNullable<ReturnType<typeof useLimits>['data']>; senders: NonNullable<ReturnType<typeof useSenders>['data']> }) {
  const navigate = useNavigate();
  const create = useCreateCampaign();
  const [senderId, setSenderId] = useState(senders[0]?.id ?? '');
  const [recipients, setRecipients] = useState<string[]>([]);
  const [subject, setSubject] = useState('');
  const [delay, setDelay] = useState('');
  const [hourly, setHourly] = useState('');
  const [bodyHtml, setBodyHtml] = useState('');
  const [start, setStart] = useState<StartChoice>({ preset: 'now' });
  const [errors, setErrors] = useState<Errors>({});
  const [done, setDone] = useState(false);
  // One key per form session: a double click or a retry after a lost response can never create two campaigns.
  const key = useRef(crypto.randomUUID());

  const now = useNow();
  const nowMin = Math.floor(now / 60_000) * 60_000;
  const startMs = resolveStart(start, nowMin);
  const delaySeconds = delay === '' ? 0 : Number(delay);
  const hourlyLimit = hourly === '' ? undefined : Number(hourly);
  const cap = Math.min(limits.maxEmailsPerHourPerSender, Number.isInteger(hourlyLimit) && hourlyLimit! > 0 ? hourlyLimit! : limits.maxEmailsPerHourPerSender);
  const spacing = Math.max(Number.isFinite(delaySeconds) ? delaySeconds : 0, Math.ceil(limits.minSendIntervalMs / 1000));

  const plan = useMemo(
    () =>
      startMs === null || !recipients.length
        ? null
        : planSchedule({
            startMs,
            count: recipients.length,
            delaySeconds: Number.isFinite(delaySeconds) && delaySeconds >= 0 ? delaySeconds : 0,
            hourlyLimit: Number.isInteger(hourlyLimit) && hourlyLimit! > 0 ? hourlyLimit : undefined,
            minIntervalMs: limits.minSendIntervalMs,
            serverCap: limits.maxEmailsPerHourPerSender,
          }),
    [startMs, recipients.length, delaySeconds, hourlyLimit, limits],
  );

  const dirty = Boolean(recipients.length || subject || bodyHtml || delay || hourly);
  const blocker = useBlocker(dirty && !done);
  const clear = (f: keyof Errors) => setErrors((e) => ({ ...e, [f]: undefined }));

  function validate(startAtMs: number): Errors | null {
    const parsed = createCampaignSchema(limits.maxRecipientsPerCampaign).safeParse({
      senderId,
      subject,
      bodyHtml,
      recipients,
      startAt: new Date(startAtMs).toISOString(),
      delaySeconds,
      hourlyLimit,
    });
    if (parsed.success) return null;
    const messages: Errors = {
      senderId: 'Choose a sender.',
      subject: 'Add a subject (up to 200 characters).',
      bodyHtml: 'Write a message.',
      delaySeconds: `Enter a whole number of seconds, 0 to ${limits.maxDelaySeconds.toLocaleString()}.`,
      hourlyLimit: 'Enter a whole number from 1 to 10,000, or leave it blank.',
      startAt: 'Pick a start time less than a year from now.',
    };
    const out: Errors = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as keyof Errors;
      if (!FIELDS.includes(field) || out[field]) continue;
      out[field] =
        field === 'recipients'
          ? issue.code === 'too_small' ? 'Add at least one recipient.' : issue.message
          : messages[field]!;
    }
    return out;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (create.isPending || done) return;
    // "Now" means the moment of the click; a custom time in the past is rejected rather than silently moved.
    const at = start.preset === 'now' ? Date.now() : startMs;
    if (at === null || (start.preset === 'custom' && at < Date.now() - 60_000)) {
      return setErrors({ startAt: at === null ? 'Pick a start time.' : 'Pick a time in the future.' });
    }
    const invalid = validate(at);
    if (invalid) {
      setErrors(invalid);
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setErrors({});
    create.mutate(
      {
        key: key.current,
        body: { senderId, subject: subject.trim(), bodyHtml, recipients, startAt: new Date(at).toISOString(), delaySeconds, ...(hourlyLimit !== undefined && { hourlyLimit }) },
      },
      {
        onSuccess: (res) => {
          toast.success(`Scheduled ${res.total.toLocaleString()} ${res.total === 1 ? 'email' : 'emails'}`);
          setDone(true);
          // Let the runway settle and the button confirm before moving on.
          setTimeout(
            () => void navigate('/scheduled', { state: { justScheduled: [new Date(res.firstScheduledAt).getTime(), new Date(res.lastScheduledAt).getTime()] } }),
            700,
          );
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 400 && err.details.length) {
            const out: Errors = {};
            for (const d of err.details) {
              const field = d.path.split('.')[0] as keyof Errors;
              if (FIELDS.includes(field) && !out[field]) out[field] = d.message;
            }
            setErrors(out);
          } else if (err instanceof ApiError && err.status === 400 && err.code === 'unknown_sender') {
            setErrors({ senderId: 'That sender is no longer available. Choose another.' });
          } else {
            toast.error(
              err instanceof ApiError && err.status === 503 ? 'Nothing was scheduled. Try again.' : err instanceof ApiError && err.status === 0 ? 'Can’t reach the server. Nothing was scheduled.' : 'Couldn’t schedule these emails. Nothing was sent.',
            );
          }
        },
      },
    );
  }

  const n = recipients.length;
  const label = done
    ? 'Scheduled'
    : n === 0 ? 'Schedule'
    : start.preset === 'now' ? `Send ${n.toLocaleString()} ${n === 1 ? 'email' : 'emails'} now`
    : `Schedule ${n.toLocaleString()} ${n === 1 ? 'email' : 'emails'}${startMs ? ` for ${formatWhen(startMs, nowMin)}` : ''}`;

  return (
    <form onSubmit={(e) => void submit(e)} noValidate aria-labelledby="compose-title">
      <h1 id="compose-title" className="mb-8 text-[28px] font-semibold">Compose</h1>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex max-w-2xl flex-col gap-5">
          <Field label="From" error={errors.senderId}>
            {(a) => (
              <Select {...a} value={senderId} onChange={(e) => { setSenderId(e.target.value); clear('senderId'); }}>
                {senders.map((s) => <option key={s.id} value={s.id}>{s.label} ({s.email})</option>)}
              </Select>
            )}
          </Field>

          <RecipientsField
            value={recipients}
            onChange={(r) => { setRecipients(r); clear('recipients'); }}
            max={limits.maxRecipientsPerCampaign}
            error={errors.recipients}
          />

          <Field label="Subject" error={errors.subject}>
            {(a) => <Input {...a} value={subject} onChange={(e) => { setSubject(e.target.value); clear('subject'); }} maxLength={200} autoComplete="off" />}
          </Field>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              label="Delay between emails (seconds)"
              error={errors.delaySeconds}
              hint={`Emails from one sender are always at least ${limits.minSendIntervalMs / 1000} s apart.`}
            >
              {(a) => <Input {...a} type="number" inputMode="numeric" min={0} max={limits.maxDelaySeconds} step={1} placeholder="0" value={delay} onChange={(e) => { setDelay(e.target.value); clear('delaySeconds'); }} />}
            </Field>
            <Field
              label="Hourly limit"
              error={errors.hourlyLimit}
              hint={`Leave blank to use the server limit of ${limits.maxEmailsPerHourPerSender.toLocaleString()} an hour.`}
            >
              {(a) => <Input {...a} type="number" inputMode="numeric" min={1} max={10000} step={1} placeholder="Server limit" value={hourly} onChange={(e) => { setHourly(e.target.value); clear('hourlyLimit'); }} />}
            </Field>
          </div>

          <div>
            <span id="body-label" className="mb-1.5 block text-[13px] font-medium">Message</span>
            <RichEditor labelledBy="body-label" invalid={Boolean(errors.bodyHtml)} onChange={(html) => { setBodyHtml(html); clear('bodyHtml'); }} />
            {errors.bodyHtml && <p className="mt-1.5 text-[13px] text-brick">{errors.bodyHtml}</p>}
          </div>
        </div>

        <div className="flex flex-col gap-6 lg:sticky lg:top-24 lg:self-start">
          <SendRunway plan={plan} count={n} spacingSeconds={spacing} cap={cap} nowMs={nowMin} settled={done} />
          <StartPicker value={start} onChange={(c) => { setStart(c); clear('startAt'); }} nowMs={nowMin} error={errors.startAt} />
          <Button type="submit" loading={create.isPending} disabled={done} className="h-12 w-full text-[15px]">
            {done && <Check className="size-5" aria-hidden />}
            {label}
          </Button>
        </div>
      </div>

      {blocker.state === 'blocked' && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="leave-title" className="fixed inset-0 z-50 grid place-items-center bg-spruce/40 p-4">
          <div className="w-full max-w-sm rounded-panel bg-surface p-6 shadow-lift">
            <p id="leave-title" className="text-lg font-semibold">Discard this campaign?</p>
            <p className="mt-2 text-slate">Nothing has been scheduled yet. If you leave, what you typed is lost.</p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => blocker.reset()}>Keep editing</Button>
              <Button onClick={() => blocker.proceed()}>Discard</Button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
