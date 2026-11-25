import { emailOk } from './campaigns.js';

export interface ParsedRecipients {
  valid: string[];
  invalid: string[];
  /** Repeats of an address already seen (case-insensitive). */
  duplicates: number;
}

// Commas, semicolons, tabs, whitespace, quotes and brackets all separate addresses; this covers CSV, TSV and pasted lists.
const SPLIT = /[\s,;"'<>()[\]]+/;
const EDGE_PUNCT = /^[.:!?]+|[.:!?]+$/g;

/**
 * Finds addresses in free text or a CSV, in any column. Uses the same check as the server's recipientsSchema,
 * so the form and the API never disagree. `ignoreWords` drops tokens without an "@" (header cells, names)
 * instead of reporting them as invalid: right for a file, wrong for what the user typed.
 */
export function parseRecipients(text: string, { ignoreWords = false } = {}): ParsedRecipients {
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  const seenInvalid = new Set<string>();
  let duplicates = 0;
  for (const raw of (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(SPLIT)) {
    const token = raw.replace(EDGE_PUNCT, '').toLowerCase();
    if (!token || (ignoreWords && !token.includes('@'))) continue;
    if (emailOk(token) && token.length <= 320) {
      if (seen.has(token)) duplicates++;
      else {
        seen.add(token);
        valid.push(token);
      }
    } else if (!seenInvalid.has(token)) {
      seenInvalid.add(token);
      invalid.push(token);
    }
  }
  return { valid, invalid, duplicates };
}
