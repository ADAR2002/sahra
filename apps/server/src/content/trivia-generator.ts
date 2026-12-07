import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { LlmService } from '../ai/llm.service.js';
import { LlmError } from '../ai/llm.types.js';
import { ACTIVE_PROMPTS } from '../ai/prompt-registry.js';
import { BLANK, type TriviaCard, type TriviaPack } from '../game/content.js';
import { answerKey, sameAnswer } from '../game/normalize.js';
import { findBlockedWord } from '../moderation/blocklist.js';

/** Ask for more than we keep: the checker throws out anything doubtful. */
export const TRIVIA_ASK_COUNT = 14;
export const TRIVIA_PACK_SIZE = 10;
export const MIN_TRIVIA_PACK_SIZE = 8;
const MAX_QUESTION_LENGTH = 100;
const MAX_ANSWER_LENGTH = 30;
const MAX_TITLE_LENGTH = 40;
const ATTEMPTS = 2;
export const TRIVIA_SCOPE = 'trivia';

const rawQuestion = z.object({
  question: z.string(),
  answer: z.string(),
  alternates: z.array(z.string()),
  decoys: z.array(z.string()),
});
const outputSchema = z.object({ title: z.string(), questions: z.array(rawQuestion) });
const replySchema = z.object({
  title: z.string().trim().min(1),
  questions: z.array(rawQuestion).min(MIN_TRIVIA_PACK_SIZE),
});
const verdictsSchema = z.object({
  verdicts: z.array(z.object({ index: z.number().int(), ok: z.boolean(), reason: z.string() })),
});

type RawQuestion = z.infer<typeof rawQuestion>;
type CleanQuestion = Omit<TriviaCard, 'id'>;

const tidy = (text: string) =>
  text
    .replace(/_{2,}|\.{3,}|…/g, BLANK)
    .replace(/(\p{L})___/gu, '$1 ___')
    .replace(/___(\p{L})/gu, '___ $1')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Turns one model reply into questions the game can use: one blank, short
 * answer, at least 2 fakes that differ from the truth and from each other,
 * no profanity, and no question we already have.
 */
export function cleanTrivia(raw: RawQuestion[], avoid: Iterable<string> = []): CleanQuestion[] {
  const seen = new Set<string>();
  for (const text of avoid) seen.add(answerKey(text));
  const out: CleanQuestion[] = [];

  for (const item of raw) {
    const question = tidy(item.question);
    const answer = tidy(item.answer);
    if (question.split(BLANK).length !== 2) continue;
    if ([...question].length > MAX_QUESTION_LENGTH) continue;
    if (!answer || [...answer].length > MAX_ANSWER_LENGTH) continue;

    const alternates = item.alternates.map(tidy).filter((a) => a && !sameAnswer(a, answer));
    const truths = [answer, ...alternates];
    const decoys: string[] = [];
    for (const decoy of item.decoys.map(tidy)) {
      if (!decoy || [...decoy].length > MAX_ANSWER_LENGTH) continue;
      if (truths.some((t) => sameAnswer(t, decoy))) continue; // a "fake" that is the truth
      if (decoys.some((d) => sameAnswer(d, decoy))) continue;
      decoys.push(decoy);
    }
    if (decoys.length < 2) continue;

    const all = [question, answer, ...alternates, ...decoys];
    if (all.some((text) => findBlockedWord(text) !== null)) continue;

    const key = answerKey(question);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ question, answer, alternates, decoys: decoys.slice(0, 3) });
  }
  return out;
}

/**
 * One trivia pack: write → clean → fact-check → keep 10. The checker also
 * guards family-friendliness. Fails closed: if the check can't run, there is
 * no pack (games use the static one).
 */
@Injectable()
export class TriviaGenerator {
  private readonly logger = new Logger(TriviaGenerator.name);

  constructor(private readonly llm: LlmService) {}

  async generate(existing: TriviaPack[] = []): Promise<TriviaPack> {
    const avoid = existing.flatMap((p) => p.questions.map((q) => q.question));
    let lastProblem = '';

    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      const reply = await this.llm.run({
        promptKey: ACTIVE_PROMPTS.triviaWriter,
        user: buildRequest(avoid),
        input: { count: TRIVIA_ASK_COUNT },
        outputSchema,
        schema: replySchema,
        scope: TRIVIA_SCOPE,
        timeoutMs: 180_000,
      });

      const cleaned = cleanTrivia(reply.questions, avoid);
      const title = reply.title.trim().slice(0, MAX_TITLE_LENGTH);
      if (cleaned.length < MIN_TRIVIA_PACK_SIZE) {
        lastProblem = `only ${cleaned.length} usable questions after cleaning`;
      } else {
        const review = await this.check(title, cleaned);
        const kept = cleaned.filter((_, i) => review.questionsOk[i]);
        const rejected = cleaned.length - kept.length;
        if (kept.length >= MIN_TRIVIA_PACK_SIZE) {
          this.logger.log(
            `trivia pack: ${kept.length} questions passed the check (${rejected} rejected)`,
          );
          return {
            id: `ai-trivia-${randomUUID().slice(0, 8)}`,
            title: review.titleOk && findBlockedWord(title) === null ? title : 'مين الكذّاب ✨',
            source: 'ai',
            questions: kept.slice(0, TRIVIA_PACK_SIZE).map((q, i) => ({
              id: `q${String(i + 1).padStart(2, '0')}`,
              ...q,
            })),
          };
        }
        lastProblem = `only ${kept.length} questions passed the check (${rejected} rejected)`;
      }
      this.logger.warn(`trivia pack, attempt ${attempt}: ${lastProblem}`);
    }
    throw new LlmError('INVALID', `could not build a trivia pack: ${lastProblem}`);
  }

  /** A second model call checks facts, fakes and tone. Throws if it can't run. */
  private async check(
    title: string,
    questions: CleanQuestion[],
  ): Promise<{ titleOk: boolean; questionsOk: boolean[] }> {
    const items = [
      title,
      ...questions.map(
        (q) => `${q.question} | answer: ${q.answer} | fakes: ${q.decoys.join(' / ')}`,
      ),
    ];
    const { verdicts } = await this.llm.run({
      promptKey: ACTIVE_PROMPTS.triviaChecker,
      user: `Check these ${items.length} items (0 = title):\n${items.map((t, i) => `${i}. ${t}`).join('\n')}`,
      input: { items },
      outputSchema: verdictsSchema,
      schema: verdictsSchema,
      scope: TRIVIA_SCOPE,
      timeoutMs: 180_000,
    });
    // An item the checker skipped counts as rejected (fail closed).
    const approved = new Set(verdicts.filter((v) => v.ok).map((v) => v.index));
    return {
      titleOk: approved.has(0),
      questionsOk: questions.map((_, i) => approved.has(i + 1)),
    };
  }
}

function buildRequest(avoid: string[]): string {
  const lines = [`Write ${TRIVIA_ASK_COUNT} questions, each about a different fact.`];
  if (avoid.length > 0) {
    lines.push(
      'We already have these questions. Do not repeat them or their facts:',
      ...avoid.slice(-60).map((text) => `- ${text}`),
    );
  }
  return lines.join('\n');
}
