import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ThemeId } from '@sahra/shared';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { ACTIVE_PROMPTS } from '../ai/prompt-registry.js';
import type { PromptPack, TriviaPack } from '../game/content.js';
import { REDIS } from '../redis/redis.module.js';

const packSchema = z.object({
  id: z.string(),
  title: z.string(),
  theme: z.string(),
  source: z.enum(['ai', 'static']),
  prompts: z.array(z.object({ id: z.string(), text: z.string() })).min(1),
});

const triviaSchema = z.object({
  id: z.string(),
  title: z.string(),
  source: z.enum(['ai', 'static']),
  questions: z
    .array(
      z.object({
        id: z.string(),
        question: z.string(),
        answer: z.string(),
        alternates: z.array(z.string()),
        decoys: z.array(z.string()).min(1),
      }),
    )
    .min(1),
});

/**
 * Generated packs, kept in Redis without expiry: one HASH per theme, packId → JSON.
 * The generator prompt's version is part of the key ("packs:pack-generator.v1:family"),
 * so moving to v2 starts a fresh shelf instead of mixing old and new packs.
 */
@Injectable()
export class PackStore {
  private readonly logger = new Logger(PackStore.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private key(theme: ThemeId): string {
    return `packs:${ACTIVE_PROMPTS.packGenerator}:${theme}`;
  }

  async list(theme: ThemeId): Promise<PromptPack[]> {
    const raw = await this.redis.hvals(this.key(theme));
    const packs: PromptPack[] = [];
    for (const json of raw) {
      try {
        packs.push(packSchema.parse(JSON.parse(json)));
      } catch {
        this.logger.warn(`skipping a corrupt pack in ${this.key(theme)}`);
      }
    }
    // HVALS order is arbitrary; sort so results are stable.
    return packs.sort((a, b) => a.id.localeCompare(b.id));
  }

  async count(theme: ThemeId): Promise<number> {
    return this.redis.hlen(this.key(theme));
  }

  async add(theme: ThemeId, pack: PromptPack): Promise<void> {
    await this.redis.hset(this.key(theme), pack.id, JSON.stringify(pack));
  }

  // ── "مين الكذّاب" questions: one shelf, not per theme ─────────────────────

  private triviaKey(): string {
    return `trivia:${ACTIVE_PROMPTS.triviaWriter}`;
  }

  async listTrivia(): Promise<TriviaPack[]> {
    const raw = await this.redis.hvals(this.triviaKey());
    const packs: TriviaPack[] = [];
    for (const json of raw) {
      try {
        packs.push(triviaSchema.parse(JSON.parse(json)));
      } catch {
        this.logger.warn(`skipping a corrupt pack in ${this.triviaKey()}`);
      }
    }
    return packs.sort((a, b) => a.id.localeCompare(b.id));
  }

  async countTrivia(): Promise<number> {
    return this.redis.hlen(this.triviaKey());
  }

  async addTrivia(pack: TriviaPack): Promise<void> {
    await this.redis.hset(this.triviaKey(), pack.id, JSON.stringify(pack));
  }
}
