import { useId } from 'react';
import { formatTime } from '../lib/format';

export type StartChoice = { preset: 'now' | 'hour' | 'tomorrow-am' | 'tomorrow-pm' | 'custom'; customMs?: number };

const atTomorrow = (nowMs: number, hour: number) => {
  const d = new Date(nowMs);
  d.setDate(d.getDate() + 1);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
};

/** The start time a choice means right now. `custom` without a valid time is null. */
export function resolveStart(c: StartChoice, nowMs: number): number | null {
  switch (c.preset) {
    case 'now': return nowMs;
    case 'hour': return nowMs + 3_600_000;
    case 'tomorrow-am': return atTomorrow(nowMs, 10);
    case 'tomorrow-pm': return atTomorrow(nowMs, 15);
    case 'custom': return c.customMs ?? null;
  }
}

const toLocalInput = (ms: number) => {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

export function StartPicker({ value, onChange, nowMs, error }: { value: StartChoice; onChange: (c: StartChoice) => void; nowMs: number; error?: string | undefined }) {
  const id = useId();
  const presets: { id: StartChoice['preset']; label: string }[] = [
    { id: 'now', label: 'Now' },
    { id: 'hour', label: 'In 1 hour' },
    { id: 'tomorrow-am', label: `Tomorrow ${formatTime(atTomorrow(nowMs, 10))}` },
    { id: 'tomorrow-pm', label: `Tomorrow ${formatTime(atTomorrow(nowMs, 15))}` },
    { id: 'custom', label: 'Pick a time' },
  ];
  return (
    <fieldset>
      <legend className="mb-2 text-[13px] font-medium">Start</legend>
      <div className="flex flex-wrap gap-2">
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={value.preset === p.id}
            onClick={() => onChange(p.id === 'custom' ? { preset: 'custom', customMs: value.customMs ?? nowMs + 3_600_000 } : { preset: p.id })}
            className={`h-9 rounded-full px-4 text-[13.5px] font-medium transition-colors ${
              value.preset === p.id ? 'bg-spruce text-surface' : 'border border-line bg-surface hover:bg-mint'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {value.preset === 'custom' && (
        <div className="mt-3">
          <label htmlFor={id} className="sr-only">Start date and time</label>
          <input
            id={id}
            type="datetime-local"
            min={toLocalInput(nowMs)}
            value={value.customMs ? toLocalInput(value.customMs) : ''}
            onChange={(e) => onChange(e.target.value ? { preset: 'custom', customMs: new Date(e.target.value).getTime() } : { preset: 'custom' })}
            aria-invalid={Boolean(error)}
            className={`h-11 rounded-input border bg-surface px-3.5 text-[15px] ${error ? 'border-brick' : 'border-line'}`}
          />
        </div>
      )}
      {error && <p className="mt-1.5 text-[13px] text-brick">{error}</p>}
    </fieldset>
  );
}
