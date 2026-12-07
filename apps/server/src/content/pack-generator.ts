import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { ThemeId } from '@sahra/shared';
import { z } from 'zod';
import { LlmService } from '../ai/llm.service.js';
import { LlmError } from '../ai/llm.types.js';
import { ACTIVE_PROMPTS } from '../ai/prompt-registry.js';
import { BLANK, type PromptPack } from '../game/content.js';
import { normalizeArabic } from '../moderation/blocklist.js';
import { ModerationService } from '../moderation/moderation.service.js';
import { themeInfo } from './themes.js';

/** Ask for more than we keep: some won't survive cleaning and review. */
export const ASK_COUNT = 26;
export const PACK_SIZE = 20;
/** Fewer than this after filtering, and the pack is not worth a game. */
export const MIN_PACK_SIZE = 17;
const MAX_PROMPT_LENGTH = 90;
const MAX_TITLE_LENGTH = 40;
const ATTEMPTS = 2;

/** The shape the API enforces while the model writes. Kept loose on purpose. */
const outputSchema = z.object({ title: z.string(), prompts: z.array(z.string()) });
/** Our stricter check of the whole reply (per-prompt rules come after). */
const replySchema = z.object({
  title: z.string().trim().min(1),
  prompts: z.array(z.string()).min(MIN_PACK_SIZE),
});

/**
 * Turns one model reply into prompts we trust: exactly one blank, short,
 * not a repeat (of each other, or of packs we already have).
 */
export function cleanPrompts(raw: string[], avoid: Iterable<string> = []): string[] {
  const seen = new Set<string>();
  for (const text of avoid) seen.add(dedupeKey(text));
  const out: string[] = [];
  for (const line of raw) {
    // Models write blanks as "____", "...", "…": settle them on our "___".
    const text = line
      .replace(/_{2,}|\.{3,}|…/g, BLANK)
      // "ولا___" → "ولا ___": a blank glued to a word reads badly on screen.
      .replace(/(\p{L})___/gu, '$1 ___')
      .replace(/___(\p{L})/gu, '___ $1')
      .replace(/\s+/g, ' ')
      .trim();
    if (text.split(BLANK).length !== 2) continue;
    if ([...text].length > MAX_PROMPT_LENGTH) continue;
    const key = dedupeKey(text);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function dedupeKey(text: string): string {
  return normalizeArabic(text).replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * One pack, end to end: write → clean → review → keep 20. Retries once if
 * too few prompts survive; after that it gives up (callers use the static pack).
 */
@Injectable()
export class PackGenerator {
  private readonly logger = new Logger(PackGenerator.name);

  constructor(
    private readonly llm: LlmService,
    private readonly moderation: ModerationService,
  ) {}

  async generate(theme: ThemeId, existing: PromptPack[] = []): Promise<PromptPack> {
    const info = themeInfo(theme);
    const scope = `packs:${theme}`;
    // Show the model what this theme already has, so new packs bring new ideas.
    const avoid = existing.flatMap((p) => p.prompts.map((c) => c.text));
    let lastProblem = '';

    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      const reply = await this.llm.run({
        promptKey: ACTIVE_PROMPTS.packGenerator,
        user: buildRequest(info.title, info.brief, avoid),
        input: { theme, themeTitle: info.title, count: ASK_COUNT },
        outputSchema,
        schema: replySchema,
        scope,
        timeoutMs: 120_000,
      });

      const cleaned = cleanPrompts(reply.prompts, avoid);
      const title = reply.title.trim().slice(0, MAX_TITLE_LENGTH);
      if (cleaned.length < MIN_PACK_SIZE) {
        lastProblem = `only ${cleaned.length} usable prompts after cleaning`;
      } else {
        const review = await this.moderation.reviewPack(title, cleaned, scope);
        const kept = cleaned.filter((_, i) => review.promptsOk[i]);
        const rejected = cleaned.length - kept.length;
        if (kept.length >= MIN_PACK_SIZE) {
          this.logger.log(
            `pack for ${theme}: ${kept.length} prompts passed review (${rejected} rejected), keeping ${Math.min(kept.length, PACK_SIZE)}`,
          );
          return {
            id: `ai-${theme}-${randomUUID().slice(0, 8)}`,
            // A title the reviewer didn't like is replaced, not the whole pack.
            title: review.titleOk ? title : info.title,
            theme,
            source: 'ai',
            prompts: kept.slice(0, PACK_SIZE).map((text, i) => ({
              id: `p${String(i + 1).padStart(2, '0')}`,
              text,
            })),
          };
        }
        lastProblem = `only ${kept.length} prompts passed review (${rejected} rejected)`;
      }
      this.logger.warn(`pack for ${theme}, attempt ${attempt}: ${lastProblem}`);
    }
    throw new LlmError('INVALID', `could not build a pack for ${theme}: ${lastProblem}`);
  }
}

function buildRequest(title: string, brief: string, avoid: string[]): string {
  const lines = [
    `Theme: "${title}", ${brief}.`,
    `Write ${ASK_COUNT} prompts for this theme: about a third of them proverbs with the ending removed, the rest everyday situations.`,
  ];
  if (avoid.length > 0) {
    lines.push(
      'We already have these prompts for this theme. Do not repeat them or their ideas:',
      ...avoid.slice(-60).map((text) => `- ${text}`),
    );
  }
  return lines.join('\n');
}
