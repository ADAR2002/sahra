import { describe, expect, it } from 'vitest';
import { scoreMatchup } from './scoring.js';

const A = { id: 'A', text: 'answer A' };
const B = { id: 'B', text: 'answer B' };
const C = { id: 'C', text: 'answer C' };
const MISSING = { id: 'X', text: null };

describe('scoreMatchup', () => {
  it('100 per vote, +100 for the winner', () => {
    const r = scoreMatchup([A, B], { v1: 'A', v2: 'A', v3: 'B' }, 1);
    expect(r).toEqual({
      points: { A: 300, B: 100 },
      winnerAnswerId: 'A',
      sweep: false,
      forfeit: false,
    });
  });

  it('a sweep (every vote, at least 2) adds 250', () => {
    const r = scoreMatchup([A, B], { v1: 'A', v2: 'A' }, 1);
    expect(r.points).toEqual({ A: 200 + 100 + 250, B: 0 });
    expect(r.sweep).toBe(true);
  });

  it('a single vote is a win but not a sweep', () => {
    const r = scoreMatchup([A, B], { v1: 'A' }, 1);
    expect(r.points.A).toBe(200);
    expect(r.sweep).toBe(false);
  });

  it('a tie has no winner and no bonus', () => {
    const r = scoreMatchup([A, B], { v1: 'A', v2: 'B' }, 1);
    expect(r).toMatchObject({ points: { A: 100, B: 100 }, winnerAnswerId: null, sweep: false });
  });

  it('no votes: nobody scores', () => {
    const r = scoreMatchup([A, B], {}, 2);
    expect(r).toMatchObject({ points: { A: 0, B: 0 }, winnerAnswerId: null });
  });

  it('applies the round multiplier to everything', () => {
    const r = scoreMatchup([A, B], { v1: 'A', v2: 'A' }, 3);
    expect(r.points.A).toBe((200 + 100 + 250) * 3);
  });

  it('forfeit: the only answer gets the win bonus, nothing else', () => {
    const r = scoreMatchup([A, MISSING], {}, 2);
    expect(r).toEqual({ points: { A: 200 }, winnerAnswerId: 'A', sweep: false, forfeit: true });
  });

  it('nobody answered: nothing at all', () => {
    expect(scoreMatchup([MISSING], {}, 1).winnerAnswerId).toBeNull();
  });

  it('final round: many answers, unique top wins', () => {
    const r = scoreMatchup([A, B, C], { a: 'B', b: 'C', c: 'B', d: 'B' }, 3);
    expect(r.winnerAnswerId).toBe('B');
    expect(r.points).toEqual({ A: 0, B: 900 + 300, C: 300 });
  });

  it('ignores votes for unknown answers', () => {
    const r = scoreMatchup([A, B], { v1: 'nope', v2: 'A' }, 1);
    expect(r.points).toEqual({ A: 200, B: 0 });
  });
});
