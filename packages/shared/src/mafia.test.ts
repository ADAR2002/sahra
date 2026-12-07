import { describe, expect, it } from 'vitest';
import {
  MAFIA_NOBODY,
  mafiaNightPayloadSchema,
  mafiaRoleCounts,
  mafiaVotePayloadSchema,
  roomModePayloadSchema,
} from './mafia.js';
import { MAX_PLAYERS } from './room.js';

describe('mafiaRoleCounts', () => {
  it('deals one mafia up to 6 players, two from 7, always a doctor and a detective', () => {
    expect(mafiaRoleCounts(5)).toEqual({ MAFIA: 1, DOCTOR: 1, DETECTIVE: 1, VILLAGER: 2 });
    expect(mafiaRoleCounts(6)).toEqual({ MAFIA: 1, DOCTOR: 1, DETECTIVE: 1, VILLAGER: 3 });
    expect(mafiaRoleCounts(7)).toEqual({ MAFIA: 2, DOCTOR: 1, DETECTIVE: 1, VILLAGER: 3 });
    expect(mafiaRoleCounts(MAX_PLAYERS)).toEqual({
      MAFIA: 2,
      DOCTOR: 1,
      DETECTIVE: 1,
      VILLAGER: 4,
    });
  });

  it('always deals exactly one role per player', () => {
    for (let n = 5; n <= MAX_PLAYERS; n++) {
      const total = Object.values(mafiaRoleCounts(n)).reduce((a, b) => a + b, 0);
      expect(total).toBe(n);
    }
  });
});

describe('mafia payloads', () => {
  const id = '5f0c2a6e-8f9b-4a51-9d0e-2b7c1d3e4f50';

  it('accepts the two modes only', () => {
    expect(roomModePayloadSchema.safeParse({ mode: 'MAFIA' }).success).toBe(true);
    expect(roomModePayloadSchema.safeParse({ mode: 'mafia' }).success).toBe(false);
  });

  it('night picks a player; the vote may also pick nobody', () => {
    expect(mafiaNightPayloadSchema.safeParse({ targetId: id }).success).toBe(true);
    expect(mafiaNightPayloadSchema.safeParse({ targetId: MAFIA_NOBODY }).success).toBe(false);
    expect(mafiaVotePayloadSchema.safeParse({ targetId: MAFIA_NOBODY }).success).toBe(true);
    expect(mafiaVotePayloadSchema.safeParse({ targetId: id }).success).toBe(true);
    expect(mafiaVotePayloadSchema.safeParse({ targetId: 'x' }).success).toBe(false);
  });
});
