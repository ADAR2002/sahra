const ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/**
 * Seeded pseudo-random generator (mulberry32). The game logic must be pure, so it
 * can't call Math.random(). Instead the seed comes in with GAME_STARTED, and the
 * generator's state is saved in the room after every step. Same seed + same events
 * = same game, which makes the tests deterministic and any bug replayable.
 *
 * Not cryptographic: fine for shuffling prompts, never use it for tokens.
 */
export class Rng {
  constructor(public state: number) {
    this.state = state | 0;
  }

  /** Float in [0, 1). */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [0, max). */
  int(max: number): number {
    return Math.floor(this.next() * max);
  }

  /** Fisher–Yates on a copy: every order is equally likely, the input is untouched. */
  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  }

  /** One random item. Throws on an empty list: callers must check first. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('pick() from an empty list');
    return items[this.int(items.length)]!;
  }

  /** Short opaque id (prompt/answer ids). Random, so it can't hint at who wrote an answer. */
  id(length = 8): string {
    let id = '';
    for (let i = 0; i < length; i++) id += ID_ALPHABET.charAt(this.int(ID_ALPHABET.length));
    return id;
  }
}
