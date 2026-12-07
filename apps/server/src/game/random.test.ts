import { describe, expect, it } from 'vitest';
import { Rng } from './random.js';

describe('Rng', () => {
  it('is deterministic: same seed, same sequence', () => {
    const a = new Rng(7);
    const b = new Rng(7);
    expect([a.next(), a.next(), a.id()]).toEqual([b.next(), b.next(), b.id()]);
  });

  it('can be resumed from its saved state (as the room does via Redis)', () => {
    const a = new Rng(7);
    a.next();
    const resumed = new Rng(a.state);
    expect(resumed.next()).toBe(a.next());
  });

  it('shuffles without touching the input and keeps every item', () => {
    const input = [1, 2, 3, 4, 5, 6];
    const out = new Rng(1).shuffle(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6]);
    expect([...out].sort()).toEqual(input);
  });

  it('int() stays in range', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 1000; i++) {
      const n = rng.int(5);
      expect(n >= 0 && n < 5 && Number.isInteger(n)).toBe(true);
    }
  });
});
