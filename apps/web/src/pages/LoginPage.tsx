import { Navigate, useSearchParams } from 'react-router';
import type { LoginErrorCode } from '@reachinbox/shared';
import { useMe } from '../api/hooks';
import { useNow } from '../lib/useNow';
import { DotTime } from '../components/ui/DotTime';
import { Logo } from '../components/ui/Logo';

const messages: Record<LoginErrorCode, string> = {
  access_denied: 'Google sign-in was cancelled. Try again when you’re ready.',
  invalid_state: 'That sign-in link expired. Start again from this page.',
  email_unverified: 'Google didn’t confirm your email address. Use an account with a verified email.',
  idp_unavailable: 'Google isn’t answering right now. Try again in a minute.',
  login_failed: 'Sign-in didn’t complete. Try again.',
};

const GoogleG = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.2 5.5-4.7 7.2l7.6 5.9c4.4-4.1 6.9-10.1 6.9-17.6z" />
    <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.8 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
  </svg>
);

// An illustration of the product, not data: three emails queued a few minutes apart.
const SAMPLE = [
  { to: 'ada@northwind.co', subject: 'Quarterly report', min: 2 },
  { to: 'grace@harbor.io', subject: 'Quarterly report', min: 3 },
  { to: 'alan@brightlab.dev', subject: 'Quarterly report', min: 4 },
];

function Board() {
  const now = useNow();
  return (
    <div className="hidden select-none flex-col justify-between bg-spruce p-12 text-surface lg:flex" aria-hidden>
      <Logo onDark />
      <div>
        <p className="text-sm text-surface/70">It is</p>
        <DotTime ms={now} className="text-[104px] text-signal" periodClass="text-[22px]" />
        <ul className="mt-10 max-w-md divide-y divide-surface/10 border-y border-surface/10">
          {SAMPLE.map((r) => (
            <li key={r.to} className="flex items-baseline justify-between gap-4 py-3.5 text-[15px]">
              <span className="truncate">{r.to}</span>
              <DotTime ms={now + r.min * 60_000} className="text-[22px] text-surface" periodClass="text-[12px]" />
            </li>
          ))}
        </ul>
      </div>
      <p className="max-w-sm text-sm leading-relaxed text-surface/70">Every email gets its own send time, paced to stay under each sender&rsquo;s hourly limit.</p>
    </div>
  );
}

export function LoginPage() {
  const [params] = useSearchParams();
  const me = useMe();
  const code = params.get('error') as LoginErrorCode | null;
  const error = code && code in messages ? messages[code] : code ? messages.login_failed : null;

  if (me.data) return <Navigate to="/scheduled" replace />;

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <Board />
      <main className="flex flex-col justify-center px-6 py-12 sm:px-16">
        <div className="mb-14 lg:hidden">
          <Logo />
        </div>
        <div className="max-w-sm">
          <h1 className="text-[28px] font-semibold leading-tight text-balance">Schedule outreach once. It sends itself, on time.</h1>
          <p className="mt-3 leading-relaxed text-slate">Write one message, paste your list, and Tempo spaces every send for you.</p>
          {error && (
            <p role="alert" className="mt-6 rounded-input border border-brick/30 bg-brick-wash px-4 py-3 text-[14px] text-brick">
              {error}
            </p>
          )}
          <a
            href="/api/auth/google"
            className="mt-8 inline-flex h-12 w-full items-center justify-center gap-3 rounded-full border border-line bg-surface font-medium shadow-sm transition-colors hover:bg-mint"
          >
            <GoogleG />
            Continue with Google
          </a>
          <p className="mt-4 text-[13px] text-slate">We only read your name, email address and photo.</p>
        </div>
      </main>
    </div>
  );
}
