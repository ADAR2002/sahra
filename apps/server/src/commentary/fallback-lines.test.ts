import { describe, expect, it } from 'vitest';
import type { CommentaryFacts } from '../game/commentary.js';
import { fallbackLine } from './fallback-lines.js';

const facts = (over: Partial<CommentaryFacts> = {}): CommentaryFacts => ({
  moment: 'ROUND_END',
  round: 1,
  totalRounds: 3,
  roundKind: 'PAIRS',
  multiplier: 1,
  standings: [
    { name: 'سامي', score: 500, rank: 1, roundPoints: 500 },
    { name: 'ليلى', score: 500, rank: 1, roundPoints: 500 },
    { name: 'رامي', score: 100, rank: 3, roundPoints: 100 },
  ],
  highlight: null,
  truthFound: null,
  ...over,
});

const every = (f: CommentaryFacts) => Array.from({ length: 12 }, (_, i) => fallbackLine(f, i));

describe('fallbackLine', () => {
  it('names everyone tied for first', () => {
    for (const line of every(facts())) {
      if (line.includes('رامي')) continue; // the "next round is yours" line
      expect(line).toContain('سامي وليلى');
    }
  });

  it('crowns the winner at game over', () => {
    for (const line of every(facts({ moment: 'GAME_OVER', round: 3 }))) {
      expect(line).toContain('سامي وليلى');
      expect(line).toMatch(/مبروك|البطولة/);
    }
  });

  it('never promises "more rounds" after the last one', () => {
    for (const line of every(facts({ round: 3 }))) expect(line).not.toContain('لسّا في جولات');
  });

  it('does not single out a "last place" when everyone is tied', () => {
    const tied = facts({
      standings: [
        { name: 'سامي', score: 0, rank: 1, roundPoints: 0 },
        { name: 'ليلى', score: 0, rank: 1, roundPoints: 0 },
      ],
    });
    for (const line of every(tied)) expect(line).not.toContain('الجولة الجاية إلك');
  });

  it('stays short enough for the TV', () => {
    for (const f of [facts(), facts({ round: 3 }), facts({ moment: 'GAME_OVER' })]) {
      for (const line of every(f)) expect(line.length).toBeLessThanOrEqual(160);
    }
  });
});
