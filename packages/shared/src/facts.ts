import { z } from 'zod';
import { answerTextSchema } from './schemas.js';

/**
 * «مين الكذّاب؟ عن الشلّة»: instead of built-in trivia, every player writes a
 * strange-but-true fact about themselves, picks the part to hide, and writes
 * one lie for it. Each fact becomes a question the others bluff on.
 */

/** Where «مين الكذّاب؟» gets its questions: the built-in facts or the players. */
export const liarSourceSchema = z.enum(['BUILTIN', 'GROUP']);
export type LiarSource = z.infer<typeof liarSourceSchema>;

export const roomLiarSourcePayloadSchema = z.object({ source: liarSourceSchema });
export type RoomLiarSourcePayload = z.input<typeof roomLiarSourcePayloadSchema>;

/** The blank players fill in (same as the built-in questions). */
export const FACT_BLANK = '___';
/** Max length of the whole fact sentence, in characters. */
export const FACT_MAX_LENGTH = 120;
/** Shown on screen as the source of a game of the players' own facts. */
export const GROUP_FACTS_TITLE = '👥 عن الشلّة';

export const factTextSchema = z
  .string()
  .transform((s) => s.trim().replace(/\s+/g, ' '))
  .refine((s) => s.length > 0, 'Fact is required')
  .refine((s) => [...s].length <= FACT_MAX_LENGTH, 'Fact is too long');

export const factSubmitPayloadSchema = z.object({
  /** The whole true sentence, e.g. "أنا أكلت 12 صحن فول بقعدة وحدة". */
  text: factTextSchema,
  /** The part of it to hide: the real answer, e.g. "12". */
  hidden: answerTextSchema,
  /** The owner's own lie for the blank, shown among the others' lies. */
  fake: answerTextSchema,
});
export type FactSubmitPayload = z.input<typeof factSubmitPayloadSchema>;

export type BlankFactResult =
  | { ok: true; question: string }
  | {
      ok: false;
      /** HAS_BLANK: the sentence already has "___". NOT_FOUND: the hidden part isn't in it. WHOLE: nothing left to see. */
      reason: 'HAS_BLANK' | 'NOT_FOUND' | 'WHOLE';
    };

/**
 * The question the others see: the sentence with its first copy of the hidden
 * part swapped for the blank. Shared so the phone's live preview and the
 * server's check can never disagree. Expects text already trimmed (as the
 * schemas above leave it).
 */
export function blankFact(text: string, hidden: string): BlankFactResult {
  if (text.includes(FACT_BLANK)) return { ok: false, reason: 'HAS_BLANK' };
  const at = hidden ? text.indexOf(hidden) : -1;
  if (at < 0) return { ok: false, reason: 'NOT_FOUND' };
  const question = `${text.slice(0, at)}${FACT_BLANK}${text.slice(at + hidden.length)}`.trim();
  // Something besides the blank must be left to read (not just "___" and a dot).
  if (question.replace(FACT_BLANK, '').replace(/[\s\p{P}]/gu, '') === '') {
    return { ok: false, reason: 'WHOLE' };
  }
  return { ok: true, question };
}
