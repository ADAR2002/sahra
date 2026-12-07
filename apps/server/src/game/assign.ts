import type { Rng } from './random.js';

/**
 * PAIRS round: N players get N prompts. After shuffling, prompt i goes to
 * players i and i+1 (wrapping around). So everyone answers exactly 2 prompts,
 * never faces the same opponent twice (for N ≥ 3), and everyone not on a
 * prompt votes on it.
 */
export function assignPairs(playerIds: readonly string[], rng: Rng): [string, string][] {
  if (playerIds.length < 3) throw new Error('assignPairs needs at least 3 players');
  const order = rng.shuffle(playerIds);
  return order.map((id, i) => [id, order[(i + 1) % order.length]!]);
}
