const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const full = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const formatTime = (ms: number | string | Date) => time.format(new Date(ms));
export const formatDateTime = (ms: number | string | Date) => full.format(new Date(ms));

const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

/** "Today", "Tomorrow", "Yesterday", else "Thu 28 Nov". */
export function dayLabel(ms: number, nowMs = Date.now()): string {
  const diff = Math.round((startOfDay(ms) - startOfDay(nowMs)) / 86_400_000);
  return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : dayShort.format(ms);
}

/** Time of day, with the day when it is not today: "2:14 PM" or "Tomorrow 10:00 AM". */
export const formatWhen = (ms: number, nowMs = Date.now()) =>
  dayLabel(ms, nowMs) === 'Today' ? formatTime(ms) : `${dayLabel(ms, nowMs)} ${formatTime(ms)}`;

/** "in 9m", "in 2h 5m", "in 30s"; null when already past or more than a day away. */
export function untilLabel(ms: number, nowMs: number): string | null {
  const s = Math.round((ms - nowMs) / 1000);
  if (s <= 0 || s > 86_400) return null;
  if (s < 60) return `in ${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `in ${m}m`;
  const h = Math.floor(m / 60);
  return m % 60 ? `in ${h}h ${m % 60}m` : `in ${h}h`;
}

/** "20 s", "2 min", "1 h". */
export function everyLabel(seconds: number): string {
  if (seconds < 120) return `${seconds} s`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
}

/** "10:00–10:59 AM": the first time drops its AM/PM when both share it (English locales). */
export function formatTimeRange(a: number, b: number): string {
  const [x, y] = [formatTime(a), formatTime(b)];
  const period = /\s?[AP]M$/i;
  const shared = x.match(period)?.[0] === y.match(period)?.[0];
  return `${shared ? x.replace(period, '') : x}–${y}`;
}
