import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { LlmService } from '../ai/llm.service.js';
import { ACTIVE_PROMPTS } from '../ai/prompt-registry.js';
import { findBlockedWord } from './blocklist.js';

const verdictsSchema = z.object({
  verdicts: z.array(z.object({ index: z.number().int(), ok: z.boolean(), reason: z.string() })),
});

export interface PackReview {
  titleOk: boolean;
  /** One entry per prompt, same order. */
  promptsOk: boolean[];
}

/**
 * Two speeds of moderation:
 * - Player answers: instant blocklist only. A model call would add seconds to
 *   every answer and cost money per player per round.
 * - AI-written packs: blocklist, then a second model reviews every line. This
 *   runs offline (before any game), so slow is fine, and it fails closed: if the
 *   review can't run, nothing from that pack is used.
 */
@Injectable()
export class ModerationService {
  constructor(private readonly llm: LlmService) {}

  /** True when a player's answer may be shown on the TV. */
  isAnswerAllowed(text: string): boolean {
    return findBlockedWord(text) === null;
  }

  /** Throws if the review itself fails: callers must then drop the whole pack. */
  async reviewPack(title: string, prompts: string[], scope: string): Promise<PackReview> {
    const items = [title, ...prompts];
    const lines = items.map((text, i) => `${i}. ${text}`).join('\n');
    const { verdicts } = await this.llm.run({
      promptKey: ACTIVE_PROMPTS.moderator,
      user: `Review these ${items.length} items (0 = title):\n${lines}`,
      input: { items },
      outputSchema: verdictsSchema,
      schema: verdictsSchema,
      scope,
      timeoutMs: 120_000,
    });

    // An item the reviewer skipped counts as rejected (fail closed).
    const approved = new Set(verdicts.filter((v) => v.ok).map((v) => v.index));
    const ok = items.map((text, i) => approved.has(i) && findBlockedWord(text) === null);
    return { titleOk: ok[0] ?? false, promptsOk: ok.slice(1) };
  }
}
