import { useId, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import { ChevronDown, Upload, X } from 'lucide-react';
import { parseRecipients } from '@reachinbox/shared';

const MAX_FILE_BYTES = 1_000_000;
const SHOWN = 3;

interface Props {
  value: string[];
  onChange: (next: string[]) => void;
  max: number;
  error?: string | undefined;
}

/** Chip input for the To field: type, paste, drop a file, or press Upload list. Reports what it found. */
export function RecipientsField({ value, onChange, max, error }: Props) {
  const id = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'info' | 'error'; text: string; invalid?: string[] } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  /** Adds the valid addresses in `raw`; returns the invalid leftovers so the caller can keep them for editing. */
  function add(raw: string, fromFile: boolean) {
    const parsed = parseRecipients(raw, { ignoreWords: fromFile });
    const have = new Set(value);
    const fresh = parsed.valid.filter((e) => !have.has(e));
    const alreadyThere = parsed.valid.length - fresh.length;
    if (value.length + fresh.length > max) {
      setNotice({ tone: 'error', text: `A campaign can have at most ${max.toLocaleString()} recipients. You have ${value.length.toLocaleString()} and tried to add ${fresh.length.toLocaleString()}.` });
      return parsed.invalid;
    }
    if (fresh.length) onChange([...value, ...fresh]);
    const dupes = parsed.duplicates + alreadyThere;
    if (fromFile || parsed.valid.length > 1 || parsed.invalid.length) {
      const bits = [`${fresh.length.toLocaleString()} ${fresh.length === 1 ? 'address' : 'addresses'} ${fromFile ? 'found' : 'added'}`];
      if (dupes) bits.push(`${dupes.toLocaleString()} ${dupes === 1 ? 'duplicate' : 'duplicates'} removed`);
      if (parsed.invalid.length) bits.push(`${parsed.invalid.length} invalid`);
      setNotice({ tone: parsed.invalid.length && !fresh.length ? 'error' : 'info', text: bits.join(', '), invalid: parsed.invalid });
    } else setNotice(null);
    return fromFile ? [] : parsed.invalid;
  }

  const commit = () => {
    if (!text.trim()) return;
    setText(add(text, false).join(' '));
  };

  async function readFile(file: File) {
    if (file.size > MAX_FILE_BYTES) return setNotice({ tone: 'error', text: 'That file is over 1 MB. Split the list and upload the parts.' });
    if (!/\.(csv|txt)$/i.test(file.name) && !file.type.startsWith('text/')) {
      return setNotice({ tone: 'error', text: 'Upload a .csv or .txt file.' });
    }
    const content = await file.text();
    if (!parseRecipients(content, { ignoreWords: true }).valid.length && !/@/.test(content)) {
      return setNotice({ tone: 'error', text: 'No email addresses found in that file.' });
    }
    add(content, true);
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (['Enter', ',', ';', ' ', 'Tab'].includes(e.key) && text.trim()) {
      if (e.key !== 'Tab') e.preventDefault();
      commit();
    } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (/[\s,;]/.test(pasted.trim())) {
      e.preventDefault();
      setText(add(`${text} ${pasted}`, false).join(' '));
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void readFile(file);
  };

  return (
    <div>
      <div className="mb-1.5 flex items-end justify-between">
        <label htmlFor={id} className="text-[13px] font-medium">To</label>
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-medium text-pine hover:bg-mint"
        >
          <Upload className="size-3.5" aria-hidden />
          Upload list
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          className="sr-only"
          tabIndex={-1}
          aria-label="Upload a CSV or text file of addresses"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void readFile(f);
          }}
        />
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex min-h-11 flex-wrap items-center gap-1.5 rounded-input border bg-surface px-2 py-1.5 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-pine ${
          dragging ? 'border-pine bg-mint' : error ? 'border-brick' : 'border-line hover:border-slate/50'
        }`}
      >
        {value.slice(0, SHOWN).map((email) => (
          <span key={email} className="inline-flex max-w-full items-center gap-1 rounded-full bg-mint py-1 pl-3 pr-1.5 text-[13px] text-spruce">
            <span className="truncate">{email}</span>
            <button type="button" aria-label={`Remove ${email}`} onClick={() => onChange(value.filter((v) => v !== email))} className="grid size-5 place-items-center rounded-full hover:bg-line">
              <X className="size-3" aria-hidden />
            </button>
          </span>
        ))}
        {value.length > SHOWN && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="inline-flex items-center gap-1 rounded-full bg-spruce px-3 py-1 text-[13px] font-medium text-surface"
          >
            +{(value.length - SHOWN).toLocaleString()}
            <ChevronDown className={`size-3 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
          </button>
        )}
        <input
          id={id}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onBlur={commit}
          aria-invalid={Boolean(error)}
          aria-describedby={`${id}-status`}
          placeholder={value.length ? '' : 'Type or paste addresses, or drop a file'}
          autoComplete="off"
          spellCheck={false}
          className="min-w-40 flex-1 bg-transparent px-1.5 py-1 text-[15px] outline-none placeholder:text-slate"
        />
      </div>

      {open && value.length > SHOWN && (
        <ul className="mt-2 max-h-48 overflow-auto rounded-input border border-line bg-surface p-1" aria-label="All recipients">
          {value.map((email) => (
            <li key={email} className="flex items-center justify-between gap-2 rounded-md px-3 py-1.5 text-[14px] hover:bg-mint/50">
              <span className="truncate">{email}</span>
              <button type="button" aria-label={`Remove ${email}`} onClick={() => onChange(value.filter((v) => v !== email))} className="grid size-6 shrink-0 place-items-center rounded-full text-slate hover:bg-line">
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div id={`${id}-status`} aria-live="polite" className="mt-1.5 min-h-5 text-[13px]">
        {error ? (
          <p className="text-brick">{error}</p>
        ) : notice ? (
          <p className={notice.tone === 'error' ? 'text-brick' : 'text-slate'}>
            {notice.text}
            {notice.invalid && notice.invalid.length > 0 && (
              <>: <span className="text-brick">{notice.invalid.slice(0, 5).join(', ')}{notice.invalid.length > 5 ? `, and ${notice.invalid.length - 5} more` : ''}</span></>
            )}
          </p>
        ) : value.length ? (
          <p className="text-slate">{value.length.toLocaleString()} {value.length === 1 ? 'recipient' : 'recipients'}</p>
        ) : null}
      </div>
    </div>
  );
}
