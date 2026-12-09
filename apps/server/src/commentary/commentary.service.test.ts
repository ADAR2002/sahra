import type { ConfigService } from '@nestjs/config';
import type { CommentaryLine } from '@sahra/shared';
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { llmServiceFor } from '../../test/ai-fakes.js';
import { createMockLlm } from '../ai/mock.provider.js';
import type { Env } from '../config/env.js';
import type { CommentaryFacts } from '../game/commentary.js';
import { ModerationService } from '../moderation/moderation.service.js';
import { COMMENTARY_LIMITS, CommentaryService } from './commentary.service.js';

const FACTS: CommentaryFacts = {
  moment: 'ROUND_END',
  round: 1,
  totalRounds: 3,
  roundKind: 'PAIRS',
  multiplier: 1,
  standings: [
    { name: 'سامي', score: 300, rank: 1, roundPoints: 300 },
    { name: 'ليلى', score: 100, rank: 2, roundPoints: 100 },
  ],
  highlight: { prompt: 'اللي بيضحك أخيراً ___', answer: 'بيضحك عالكل', by: ['سامي'], votes: 1 },
  truthFound: null,
};

/** Just enough Redis for get/set. */
class FakeRedis {
  readonly data = new Map<string, string>();
  get(key: string) {
    return Promise.resolve(this.data.get(key) ?? null);
  }
  set(key: string, value: string) {
    this.data.set(key, value);
    return Promise.resolve('OK');
  }
}

function setup(llmOn = true) {
  const mock = createMockLlm();
  const { llm, usage } = llmServiceFor(llmOn ? mock : null);
  const config = {
    get: (k: keyof Env) =>
      ({ LLM_HOST_MODEL: 'claude-haiku-5-5', ROOM_TTL_SECONDS: 60 })[k as string],
  } as unknown as ConfigService<Env, true>;
  const service = new CommentaryService(
    llm,
    new ModerationService(llm),
    new FakeRedis() as unknown as Redis,
    config,
  );
  const lines: CommentaryLine[] = [];
  const speak = (room = 'ABCD', facts = FACTS) =>
    service.speak(room, facts, (line) => lines.push(line));
  return { mock, usage, service, lines, speak };
}

describe('CommentaryService', () => {
  it('narrates Mafia with its own prompt', async () => {
    const { mock, speak } = setup();
    const line = await speak('ABCD', {
      moment: 'MAFIA_DAWN',
      round: 2,
      outcome: 'KILLED',
      out: { name: 'ليلى', role: 'VILLAGER' },
      votes: [],
      alive: ['سامي', 'رامي'],
      mafiaLeft: 1,
      winner: null,
      mafia: [],
    });
    expect(mock.streamCalls[0]!.promptKey).toBe('mafia-narrator.v1');
    expect(line).toMatchObject({ moment: 'MAFIA_DAWN', round: 2, source: 'ai', done: true });
    expect(line.text).toContain('ليلى');
  });

  it('streams whole words as they arrive, then the finished line', async () => {
    const { mock, lines, speak } = setup();
    mock.enqueue('host', { data: 'يا سلام! سامي طار بالنقاط 🚀 مين رح يلحقو؟' });
    const final = await speak();

    expect(final).toMatchObject({ done: true, source: 'ai', moment: 'ROUND_END', round: 1 });
    expect(final.text).toBe('يا سلام! سامي طار بالنقاط 🚀 مين رح يلحقو؟');
    expect(lines[0]).toMatchObject({ text: '', done: false }); // "thinking…"
    const streamed = lines.filter((l) => !l.done).map((l) => l.text);
    // Grows one word at a time, never shrinks, never shows half a word.
    for (let i = 1; i < streamed.length; i++) {
      expect(streamed[i]!.startsWith(streamed[i - 1]!)).toBe(true);
    }
    expect(streamed).toContain('يا سلام!');
    expect(lines.at(-1)).toEqual(final);
    expect(new Set(lines.map((l) => l.id)).size).toBe(1);
  });

  it('asks the fast host model, with the facts fenced off as data', async () => {
    const { mock, usage, speak } = setup();
    await speak('WXYZ');
    const call = mock.streamCalls[0]!;
    expect(call.model).toBe('claude-haiku-5-5');
    expect(call.maxTokens).toBe(COMMENTARY_LIMITS.maxTokens);
    expect(call.system).toContain('الحكواتي');
    expect(call.user).toMatch(/^<game_data>\n\{.*"سامي".*\}\n<\/game_data>$/s);
    expect(usage.records).toMatchObject([{ ok: true, promptKey: 'host.v1', scope: 'host:WXYZ' }]);
  });

  it('stops the model and falls back when a streamed word trips the filter', async () => {
    const { mock, lines, speak } = setup();
    mock.enqueue('host', { data: 'سامي بالصدارة يا شرموطة وكمان كلام بعدها كتير' });
    const final = await speak();

    expect(final.source).toBe('fallback');
    expect(lines.some((l) => l.text.includes('شرموطة'))).toBe(false);
    expect(mock.streamCalls[0]!.signal.aborted).toBe(true);
  });

  it('falls back when the model fails or is too slow', async () => {
    const { mock, speak } = setup();
    mock.enqueue('host', { error: 'TIMEOUT' }, { error: 'REFUSED' });
    expect((await speak()).source).toBe('fallback');
    expect((await speak()).source).toBe('fallback');
  });

  it('falls back on an empty reply', async () => {
    const { mock, speak } = setup();
    mock.enqueue('host', { data: '   ' });
    expect((await speak()).source).toBe('fallback');
  });

  it('with the AI off, says a ready-made line at once (one message, no model)', async () => {
    const { lines, speak } = setup(false);
    const final = await speak();
    expect(final).toMatchObject({ source: 'fallback', done: true });
    // The line is picked at random: some name the leader, one cheers on the last player.
    expect(final.text).toMatch(/سامي|ليلى/);
    expect(lines).toEqual([final]);
  });

  it('keeps the last line for a host screen that reloads', async () => {
    const { service, speak } = setup();
    expect(await service.latest('ABCD')).toBeNull();
    const final = await speak('ABCD');
    expect(await service.latest('ABCD')).toEqual(final);
  });

  it('caps model calls per room; past the cap the lines are ready-made', async () => {
    const { mock, speak } = setup();
    const sources: string[] = [];
    for (let i = 0; i < COMMENTARY_LIMITS.callsPerWindow + 2; i++) {
      sources.push((await speak('ABCD')).source);
    }
    expect(mock.streamCalls).toHaveLength(COMMENTARY_LIMITS.callsPerWindow);
    expect(sources.slice(-2)).toEqual(['fallback', 'fallback']);
    // Another room is not affected.
    expect((await speak('EFGH')).source).toBe('ai');
  });
});
