import type { RoomPhase, SessionEndReason } from '@sahra/shared';

/**
 * Server-side truth about a room. This is what lives in Redis.
 * Contains secrets (token hashes, socket ids), so it is NEVER sent to clients:
 * use toRoomView() for that.
 */
export interface RoomState {
  code: string;
  phase: RoomPhase;
  /** In join order. */
  players: PlayerState[];
  vipId: string | null;
  hostTokenHash: string;
  /** The socket currently showing the host screen, or null if disconnected. */
  hostSocketId: string | null;
  createdAt: number;
  updatedAt: number;
  version: number;
}

export interface PlayerState {
  id: string;
  nickname: string;
  color: number;
  tokenHash: string;
  /** The ONE socket holding this seat, or null if disconnected. */
  socketId: string | null;
  joinedAt: number;
}

/** Who is asking. Derived by the server from socket.data, never from the payload. */
export type Actor = { role: 'host' } | { role: 'player'; playerId: string };

export type RoomEvent =
  | {
      type: 'PLAYER_JOINED';
      playerId: string;
      nickname: string;
      tokenHash: string;
      socketId: string;
    }
  | { type: 'PLAYER_REJOINED'; playerId: string; tokenHash: string; socketId: string }
  | { type: 'HOST_REJOINED'; tokenHash: string; socketId: string }
  | { type: 'SOCKET_DISCONNECTED'; socketId: string }
  | { type: 'PLAYER_LEFT'; playerId: string }
  | { type: 'PLAYER_KICKED'; actor: Actor; playerId: string }
  | { type: 'GAME_STARTED'; actor: Actor };

/**
 * Side effects the reducer *asks for* but doesn't perform (it does no I/O).
 * The gateway carries them out. "Functional core, imperative shell."
 */
export type RoomEffect = { type: 'END_SESSION'; socketId: string; reason: SessionEndReason };

export interface RoomContext {
  now: number;
}
