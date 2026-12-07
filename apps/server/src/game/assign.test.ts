import { describe, expect, it } from 'vitest';
import { assignPairs } from './assign.js';
import { Rng } from './random.js';

describe('assignPairs', () => {
  for (let n = 3; n <= 8; n++) {
    it(`${n} players: ${n} prompts, everyone on exactly 2, never paired with themselves`, () => {
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      const pairs = assignPairs(ids, new Rng(n));
      expect(pairs).toHaveLength(n);
      for (const [a, b] of pairs) expect(a).not.toBe(b);
      for (const id of ids) expect(pairs.filter((pair) => pair.includes(id))).toHaveLength(2);
      // No two prompts with the same two players.
      const keys = pairs.map((pair) => [...pair].sort().join('+'));
      expect(new Set(keys).size).toBe(n);
    });
  }

  it('refuses fewer than 3 players', () => {
    expect(() => assignPairs(['a', 'b'], new Rng(1))).toThrow();
  });
});
