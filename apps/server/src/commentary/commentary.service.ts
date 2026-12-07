import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CommentaryLine } from '@sahra/shared';
import type { Redis } from 'ioredis';
import { randomInt, randomUUID } from 'node:crypto';
import { LlmService } from '../ai/llm.service.js';
import { ACTIVE_PROMPTS } from '../ai/prompt-registry.js';
import type { Env } from '../config/env.js';
import { type CommentaryFacts, isMafiaFacts } from '../game/commentary.js';
import { ModerationService } from '../moderation/moderation.service.js';
import { REDIS } from '../redis/redis.module.js';
import { fallbackLine } from './fallback-lines.js';
import { clipLine, completeWords } from './line-text.js';

/** Time limits for one line. The first words must show up while people still look. */
export const COMMENTARY_LIMITS = {
  firstTextMs: 3_000,
  totalMs: 8_000,
  /** ~2 short Arabic sentences, with room to spare; the char cap does the rest. */
  maxTokens: 200,
  /**
   * Per room: a party game needs 4 lines, a Mafia game about 2 a day (dawn and
   * verdict) plus the end. Anything past this is a bug or abuse.
   */
  callsPerWindow: 12,
  windowMs: 10 * 60_000,
} as const;

type Emit = (line: CommentaryLine) => void;

/**
 * «الحكواتي»: writes the host's line for a moment of the game and streams it,
 * word by word, through `emit`. Never throws and never blocks the game: if
 * the model is off, slow, failing, or writes something the filter stops, a
 * ready-made line takes its place.
 */
@Injectable()
export class CommentaryService {
  private readonly logger = new Logger(CommentaryService.name);
  private readonly model: string;
  private readonly ttlSeconds: number;
  /** Room code → when its recent model calls started. In memory: it's only a guard rail. */
  private readonly recentCalls = new Map<string, number[]>();

  constructor(
    private readonly llm: LlmService,
    private readonly moderation: ModerationService,
    @Inject(REDIS) private readonly redis: Redis,
    config: ConfigService<Env, true>,
  ) {
    this.model = config.get('LLM_HOST_MODEL', { infer: true });
    this.ttlSeconds = config.get('ROOM_TTL_SECONDS', { infer: true });
  }

  async speak(roomCode: string, facts: CommentaryFacts, emit: Emit): Promise<CommentaryLine> {
    const base = { id: randomUUID().slice(0, 8), moment: facts.moment, round: facts.round };
    const written =
      this.llm.enabled && this.allowCall(roomCode)
        ? await this.write(roomCode, facts, base, emit)
        : null;
    const line: CommentaryLine = written ?? {
      ...base,
      text: fallbackLine(facts, randomInt(1_000)),
      done: true,
      source: 'fallback',
    };
    emit(line);
    await this.save(roomCode, line);
    return line;
  }

  /** The room's last finished line, for a host screen that reconnects. */
  async latest(roomCode: string): Promise<CommentaryLine | null> {
    try {
      const raw = await this.redis.get(key(roomCode));
      return raw ? (JSON.parse(raw) as CommentaryLine) : null;
    } catch {
      return null;
    }
  }

  /** The model's line, or null if anything went wrong (the caller falls back). */
  private async write(
    roomCode: string,
    facts: CommentaryFacts,
    base: Pick<CommentaryLine, 'id' | 'moment' | 'round'>,
    emit: Emit,
  ): Promise<CommentaryLine | null> {
    emit({ ...base, text: '', done: false, source: 'ai' }); // "the host is thinking…"
    const filter = new AbortController();
    let raw = '';
    let shown = '';
    try {
      const result = await this.llm.stream(
        {
          promptKey: isMafiaFacts(facts) ? ACTIVE_PROMPTS.mafiaNarrator : ACTIVE_PROMPTS.host,
          // Names and answers were typed by players: fenced off as data (see the prompt).
          user: `<game_data>\n${JSON.stringify(facts)}\n</game_data>`,
          input: { facts },
          scope: `host:${roomCode}`,
          model: this.model,
          maxTokens: COMMENTARY_LIMITS.maxTokens,
          firstTextMs: COMMENTARY_LIMITS.firstTextMs,
          totalMs: COMMENTARY_LIMITS.totalMs,
          signal: filter.signal,
        },
        (delta) => {
          raw += delta;
          // Only whole words reach the TV, and only after the filter saw them.
          const next = clipLine(completeWords(raw));
          if (next.length <= shown.length) return;
          if (!this.moderation.isAnswerAllowed(next)) {
            this.logger.warn(`host line for ${roomCode} stopped by the word filter`);
            filter.abort();
            return;
          }
          shown = next;
          emit({ ...base, text: shown, done: false, source: 'ai' });
        },
      );
      const text = clipLine(result.text, result.stop === 'max_tokens');
      if (!text || !this.moderation.isAnswerAllowed(text)) return null;
      return { ...base, text, done: true, source: 'ai' };
    } catch (err) {
      this.logger.warn(`host line for ${roomCode} fell back: ${(err as Error).message}`);
      return null;
    }
  }

  private allowCall(roomCode: string): boolean {
    const now = Date.now();
    const recent = (this.recentCalls.get(roomCode) ?? []).filter(
      (at) => now - at < COMMENTARY_LIMITS.windowMs,
    );
    const allowed = recent.length < COMMENTARY_LIMITS.callsPerWindow;
    if (allowed) recent.push(now);
    else this.logger.warn(`room ${roomCode} hit the host call limit: using a ready-made line`);
    if (recent.length > 0) this.recentCalls.set(roomCode, recent);
    else this.recentCalls.delete(roomCode);
    return allowed;
  }

  private async save(roomCode: string, line: CommentaryLine): Promise<void> {
    try {
      await this.redis.set(key(roomCode), JSON.stringify(line), 'EX', this.ttlSeconds);
    } catch (err) {
      this.logger.warn(`could not save host line: ${(err as Error).message}`);
    }
  }
}

const key = (roomCode: string) => `commentary:${roomCode}`;
