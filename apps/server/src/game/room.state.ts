import type { RoomPhase, SessionEndReason, ThemeChoice } from '@sahra/shared';
import type { PackSource } from '@sahra/shared';
import type { PromptCard, PromptPack } from './content.js';
import type { MatchupResult } from './scoring.js';
import type { Timings } from './timings.js';

/**
 * Bump when RoomState's shape changes incompatibly. Rooms saved by an older
 * server are then treated as expired instead of crashing the new code.
 * (2 = Phase 2: deadline, game, scores. 3 = Phase 3: theme, usedPackIds.)
 */
export const ROOM_SCHEMA = 3;

/**
 * Server-side truth about a room. This is what lives in Redis.
 * Contains secrets (token hashes, socket ids), so it is NEVER sent to clients:
 * use toRoomView() for that.
 */
export interface RoomState {
  schema: number;
  code: string;
  phase: RoomPhase;
  /** In join order. */
  players: PlayerState[];
  vipId: string | null;
  hostTokenHash: string;
  /** The socket currently showing the host screen, or null if disconnected. */
  hostSocketId: string | null;
  /** When the current phase ends (epoch ms), or null if it waits for people. */
  deadline: number | null;
  /** Null in the lobby. */
  game: GameState | null;
  theme: ThemeChoice;
  /** Packs this room already played, so "play again" gets fresh prompts. */
  usedPackIds: string[];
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
  score: number;
}

export interface GameState {
  /** Seeded generator state, saved after every step (see random.ts). */
  rngState: number;
  packId: string;
  packTitle: string;
  packSource: PackSource;
  /** The pack, shuffled once at the start. Drawn in order, so no repeats within a game. */
  deck: PromptCard[];
  deckIndex: number;
  /** 1-based. */
  round: number;
  /** This round's prompts and who must answer each. */
  prompts: RoundPrompt[];
  submissions: Submission[];
  /** Built when answering ends: one per prompt that got at least one answer. */
  matchups: MatchupState[];
  matchupIndex: number;
  /** Points earned this round, by player id. */
  roundPoints: Record<string, number>;
}

export interface RoundPrompt {
  id: string;
  text: string;
  authorIds: string[];
}

export interface Submission {
  promptId: string;
  authorId: string;
  text: string;
}

export interface MatchupState {
  promptId: string;
  prompt: string;
  /** Shuffled. PAIRS keeps a missing answer as text: null (shown as "didn't answer"). */
  answers: { id: string; authorId: string; text: string | null }[];
  /** Who may vote. */
  voterIds: string[];
  /** Voter id → answer id. */
  votes: Record<string, string>;
  result: MatchupResult | null;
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
  | { type: 'GAME_STARTED'; actor: Actor; seed: number; pack: PromptPack }
  | { type: 'ANSWER_SUBMITTED'; playerId: string; promptId: string; text: string }
  | { type: 'VOTE_CAST'; playerId: string; answerId: string }
  /** A phase timer fired. Ignored unless `deadline` is still the room's current one. */
  | { type: 'DEADLINE_REACHED'; deadline: number }
  | { type: 'GAME_RESTARTED'; actor: Actor }
  | { type: 'THEME_SELECTED'; actor: Actor; theme: ThemeChoice };

/**
 * Side effects the reducer *asks for* but doesn't perform (it does no I/O).
 * The gateway carries them out. "Functional core, imperative shell."
 */
export type RoomEffect = { type: 'END_SESSION'; socketId: string; reason: SessionEndReason };

export interface RoomContext {
  now: number;
  /** Defaults to DEFAULT_TIMINGS. */
  timings?: Timings;
}
