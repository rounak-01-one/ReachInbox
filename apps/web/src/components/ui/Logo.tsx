/** Tempo: a clock ring that is also a send arc, plus a dot-matrix wordmark (time is the product). */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="9" fill="#14302A" />
      <circle cx="16" cy="16" r="9" fill="none" stroke="#19B15E" strokeWidth="2.5" />
      <path d="M16 10.5V16l3.5 2.2" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ onDark = false }: { onDark?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${onDark ? 'text-surface' : 'text-spruce'}`}>
      <LogoMark />
      <span className="font-dot text-[24px] font-bold leading-none tracking-wide">tempo</span>
    </span>
  );
}
