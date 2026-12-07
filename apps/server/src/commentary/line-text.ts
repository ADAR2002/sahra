import { COMMENTARY_MAX_CHARS } from '@sahra/shared';

const SENTENCE_END = /[.!?؟…]/;

/**
 * The part of a growing reply that is safe to show: whole words only. The
 * last piece may be half a word, and half a word can't be checked against the
 * blocklist (or would flash a broken word on the TV).
 */
export function completeWords(raw: string): string {
  if (/\s$/.test(raw)) return raw;
  const lastSpace = raw.search(/\s\S*$/);
  return lastSpace === -1 ? '' : raw.slice(0, lastSpace);
}

/**
 * Tidies a line for the TV and enforces the hard length cap. `cutOff` = the
 * model was stopped mid-reply, so the tail is probably half a sentence.
 */
export function clipLine(text: string, cutOff = false, max = COMMENTARY_MAX_CHARS): string {
  const clean = text
    .replace(/\s+/g, ' ')
    .trim()
    // Models sometimes wrap the whole line in quotes.
    .replace(/^["'«“]+|["'»”]+$/g, '')
    .trim();
  if (clean.length <= max && !cutOff) return clean;

  const head = clean.length <= max ? clean : clean.slice(0, max);
  // Prefer ending on a whole sentence (keeping an emoji right after it).
  let end = -1;
  for (let i = head.length - 1; i >= 0; i--) {
    if (SENTENCE_END.test(head[i]!)) {
      end = i + 1;
      break;
    }
  }
  // ...unless that would throw away most of the line.
  if (end > head.length / 3) {
    const rest = head.slice(end).match(/^\s*\p{Extended_Pictographic}/u)?.[0] ?? '';
    return (head.slice(0, end) + rest).trim();
  }
  // No sentence end: whole words, then an ellipsis.
  const lastSpace = head.lastIndexOf(' ');
  return `${(lastSpace > 0 ? head.slice(0, lastSpace) : head).trim()}…`;
}
