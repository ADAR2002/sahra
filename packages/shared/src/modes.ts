import { z } from 'zod';
import { MAFIA_MIN_PLAYERS } from './mafia.js';
import { MIN_PLAYERS } from './room.js';

/**
 * Which game a room plays, picked in the lobby:
 * - PARTY «سهرة الضحك»: a pair round, a «مين الكذّاب؟» round, then a final.
 * - LIAR «مين الكذّاب؟»: the bluff game on its own, three rounds of it.
 * - MAFIA «مافيا الحارة»: hidden roles (see mafia.ts).
 */
export const gameModeSchema = z.enum(['PARTY', 'LIAR', 'MAFIA']);
export type GameMode = z.infer<typeof gameModeSchema>;

export const roomModePayloadSchema = z.object({ mode: gameModeSchema });
export type RoomModePayload = z.input<typeof roomModePayloadSchema>;

/** Connected players needed to start this game. */
export function minPlayersFor(mode: GameMode): number {
  return mode === 'MAFIA' ? MAFIA_MIN_PLAYERS : MIN_PLAYERS;
}
