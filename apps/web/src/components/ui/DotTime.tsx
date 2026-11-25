const parts = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** A time of day in the dot-matrix face; AM/PM stays small and in the UI font so the numerals never wrap. */
export function DotTime({ ms, className = '', periodClass = 'text-[13px]' }: { ms: number; className?: string; periodClass?: string }) {
  const p = parts.formatToParts(new Date(ms));
  const period = p.find((x) => x.type === 'dayPeriod')?.value;
  const clock = p
    .filter((x) => x.type !== 'dayPeriod')
    .map((x) => x.value)
    .join('')
    .trim();
  return (
    <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap" aria-label={parts.format(new Date(ms))}>
      <span aria-hidden className={`font-dot font-bold leading-none ${className}`}>{clock}</span>
      {period && <span aria-hidden className={`font-sans font-medium text-slate ${periodClass}`}>{period}</span>}
    </span>
  );
}
