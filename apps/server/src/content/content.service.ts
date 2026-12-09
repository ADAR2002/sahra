import { randomInt } from 'node:crypto';
import { type BeforeApplicationShutdown, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { THEME_IDS, type ThemeChoice, type ThemeId } from '@sahra/shared';
import { LlmService } from '../ai/llm.service.js';
import type { Env } from '../config/env.js';
import type { PromptPack, TriviaPack } from '../game/content.js';
import { PackGenerator } from './pack-generator.js';
import { PackStore } from './pack-store.js';
import { builtinPackFor } from './prompts.ar.js';
import { TriviaGenerator } from './trivia-generator.js';
import { SYRIAN_TRIVIA_PACK } from './trivia.ar.js';

/** Background jobs are keyed by shelf: one per theme, plus the trivia shelf. */
type Shelf = ThemeId | 'trivia';

/** Past this many packs per theme we stop writing new ones, even for busy rooms. */
const SHELF_LIMIT_FACTOR = 4;
const SHUTDOWN_WAIT_MS = 10_000;

/**
 * Where a game's prompts come from.
 *
 * The rule: never make players wait for a model. Packs are written ahead of
 * time (by `pnpm gen:packs`, or in the background when a theme runs low) and
 * kept in Redis. Starting a game only *reads* a pack, so it's instant; if no
 * AI pack is ready, or anything fails, the built-in static pack is used.
 */
@Injectable()
export class ContentService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(ContentService.name);
  private readonly target: number;
  /** At most one generation per shelf at a time. */
  private readonly inflight = new Map<Shelf, Promise<void>>();
  private closing = false;

  constructor(
    private readonly store: PackStore,
    private readonly generator: PackGenerator,
    private readonly triviaGenerator: TriviaGenerator,
    private readonly llm: LlmService,
    config: ConfigService<Env, true>,
  ) {
    this.target = config.get('PACKS_PER_THEME', { infer: true });
  }

  /** Picks a pack this room hasn't played yet. Never throws, never waits on a model. */
  async packForGame(choice: ThemeChoice, usedPackIds: readonly string[]): Promise<PromptPack> {
    const builtin = () => builtinPackFor(choice, usedPackIds, randomInt);
    if (!this.llm.enabled) return builtin();
    // 'random': try themes in random order, so a theme with packs ready wins.
    const order = choice === 'random' ? shuffled(THEME_IDS) : [choice];
    try {
      for (const theme of order) {
        const packs = await this.store.list(theme);
        const fresh = packs.filter((p) => !usedPackIds.includes(p.id));
        if (fresh.length === 0) continue;
        this.topUp(theme, packs.length, fresh.length - 1);
        return fresh[randomInt(fresh.length)]!;
      }
      // Nothing fresh anywhere: play the static pack now, write one for next time.
      const theme = order[0]!;
      this.topUp(theme, await this.store.count(theme), 0);
    } catch (err) {
      this.logger.warn(`could not read packs, using the static pack: ${(err as Error).message}`);
    }
    return builtin();
  }

  /** Questions for the "مين الكذّاب" round, same rules as packForGame. */
  async triviaForGame(usedPackIds: readonly string[]): Promise<TriviaPack> {
    if (!this.llm.enabled) return SYRIAN_TRIVIA_PACK;
    try {
      const packs = await this.store.listTrivia();
      const fresh = packs.filter((p) => !usedPackIds.includes(p.id));
      const freshLeft = Math.max(0, fresh.length - 1);
      this.background('trivia', () => Promise.resolve(this.wanted(packs.length, freshLeft)));
      if (fresh.length > 0) return fresh[randomInt(fresh.length)]!;
    } catch (err) {
      this.logger.warn(`could not read trivia, using the static pack: ${(err as Error).message}`);
    }
    return SYRIAN_TRIVIA_PACK;
  }

  /** The host picked a theme: make sure packs for it are on their way. Never throws. */
  prepare(choice: ThemeChoice): void {
    if (!this.llm.enabled || choice === 'random') return;
    this.background(choice, async () => {
      const total = await this.store.count(choice);
      return this.wanted(total, total);
    });
  }

  /** After a game picked a pack: refill the shelf if it's running low. */
  private topUp(theme: ThemeId, total: number, freshLeft: number): void {
    this.background(theme, () => Promise.resolve(this.wanted(total, freshLeft)));
  }

  /**
   * How many packs to write: up to PACKS_PER_THEME, plus one extra when this
   * room has played every pack (up to a limit, so one marathon room can't
   * spend forever).
   */
  private wanted(total: number, freshLeft: number): number {
    const extra = freshLeft === 0 && total < this.target * SHELF_LIMIT_FACTOR ? 1 : 0;
    return Math.max(this.target - total, extra);
  }

  /** Runs a decide-then-write job for a shelf in the background; returns at once. */
  private background(shelf: Shelf, decide: () => Promise<number>): void {
    if (this.closing || this.inflight.has(shelf)) return;
    // Registered before any await, so whenIdle() and the per-shelf guard see it at once.
    const job = decide()
      .then(async (count) => {
        if (count <= 0) return;
        if (shelf === 'trivia') await this.generateTrivia(count);
        else await this.generate(shelf, count);
      })
      .catch((err: Error) => this.logger.warn(`background job for ${shelf} failed: ${err.message}`))
      .finally(() => this.inflight.delete(shelf));
    this.inflight.set(shelf, job);
  }

  /** Writes `count` new packs for a theme, one after another. Used by gen:packs too. */
  async generate(theme: ThemeId, count: number): Promise<number> {
    let written = 0;
    for (let i = 0; i < count && !this.closing; i++) {
      try {
        const existing = await this.store.list(theme);
        const pack = await this.generator.generate(theme, existing);
        if (this.closing) break;
        await this.store.add(theme, pack);
        written++;
        this.logger.log(
          `new pack ${pack.id} "${pack.title}" (${existing.length + 1} for ${theme})`,
        );
      } catch (err) {
        this.logger.warn(`could not write a pack for ${theme}: ${(err as Error).message}`);
        break;
      }
    }
    return written;
  }

  /** Writes `count` new trivia packs, one after another. Used by gen:packs --trivia too. */
  async generateTrivia(count: number): Promise<TriviaPack[]> {
    const written: TriviaPack[] = [];
    for (let i = 0; i < count && !this.closing; i++) {
      try {
        const existing = await this.store.listTrivia();
        const pack = await this.triviaGenerator.generate(existing);
        if (this.closing) break;
        await this.store.addTrivia(pack);
        written.push(pack);
        this.logger.log(
          `new trivia pack ${pack.id} "${pack.title}" (${existing.length + 1} total)`,
        );
      } catch (err) {
        this.logger.warn(`could not write a trivia pack: ${(err as Error).message}`);
        break;
      }
    }
    return written;
  }

  /** Resolves when no background generation is running. For tests and scripts. */
  async whenIdle(): Promise<void> {
    while (this.inflight.size > 0) await Promise.allSettled([...this.inflight.values()]);
  }

  async beforeApplicationShutdown(): Promise<void> {
    // Stop starting new work, give running work a moment (it needs Redis, which
    // closes right after this), then let go.
    this.closing = true;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      this.whenIdle(),
      new Promise((resolve) => (timer = setTimeout(resolve, SHUTDOWN_WAIT_MS))),
    ]);
    clearTimeout(timer);
  }
}

function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
