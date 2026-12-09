import { describe, expect, it } from 'vitest';
import { MAFIA_MIN_PLAYERS } from './mafia.js';
import { minPlayersFor, roomModePayloadSchema } from './modes.js';
import { MIN_PLAYERS } from './room.js';

describe('game modes', () => {
  it('accepts the three modes only', () => {
    for (const mode of ['PARTY', 'LIAR', 'MAFIA']) {
      expect(roomModePayloadSchema.safeParse({ mode }).success).toBe(true);
    }
    expect(roomModePayloadSchema.safeParse({ mode: 'mafia' }).success).toBe(false);
    expect(roomModePayloadSchema.safeParse({}).success).toBe(false);
  });

  it('Mafia needs more players than the two answer games', () => {
    expect(minPlayersFor('PARTY')).toBe(MIN_PLAYERS);
    expect(minPlayersFor('LIAR')).toBe(MIN_PLAYERS);
    expect(minPlayersFor('MAFIA')).toBe(MAFIA_MIN_PLAYERS);
  });
});
