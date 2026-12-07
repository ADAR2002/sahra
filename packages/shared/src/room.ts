/** 20 letters: no vowels (avoids spelling words by accident) and no O/I/L (look like 0/1). */
export const ROOM_CODE_ALPHABET = 'BCDFGHJKMNPQRSTVWXYZ';
export const ROOM_CODE_LENGTH = 4;

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
export const NICKNAME_MAX_LENGTH = 12;

/** Grows in Phase 2 (ANSWERING, VOTING, RESULTS, GAME_OVER...). */
export type RoomPhase = 'LOBBY' | 'ROUND_INTRO';

/** What clients see about a player. Never contains tokens or socket ids. */
export interface PlayerView {
  id: string;
  nickname: string;
  /** Index into the client's avatar palette (0..MAX_PLAYERS-1), unique within the room. */
  color: number;
  connected: boolean;
  isVip: boolean;
}

/** Snapshot of a room as broadcast to every client in it after each change. */
export interface RoomView {
  code: string;
  phase: RoomPhase;
  /** In join order. */
  players: PlayerView[];
  hostConnected: boolean;
  /** Increments on every change. Handy for debugging and spotting stale snapshots. */
  version: number;
}

export type SessionEndReason = 'KICKED' | 'REPLACED' | 'ROOM_CLOSED';
