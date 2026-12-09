import type { Ack } from './ack.js';
import type { CommentaryLine } from './commentary.js';
import type { FactSubmitPayload, RoomLiarSourcePayload } from './facts.js';
import type { CategoryPickPayload, RoomThemePayload } from './content.js';
import type { MafiaNightPayload, MafiaVotePayload } from './mafia.js';
import type { RoomModePayload } from './modes.js';
import type { MeView, RoomView, SessionEndReason } from './room.js';
import type {
  CharacterPickPayload,
  CreatePhonesRoomPayload,
  AnswerSubmitPayload,
  EmptyPayload,
  HostRejoinPayload,
  JoinRoomPayload,
  KickPayload,
  PingPayload,
  PlayerRejoinPayload,
  PongPayload,
  VoteCastPayload,
} from './schemas.js';

/**
 * The socket contract. Socket.IO's generics take these interfaces on both sides:
 *   server: new Server<ClientToServerEvents, ServerToClientEvents>()
 *   client: io() as Socket<ServerToClientEvents, ClientToServerEvents>
 * Renaming or reshaping an event here breaks the build in both apps, not at runtime.
 */

export interface CreateRoomResult {
  hostToken: string;
  room: RoomView;
}

export interface JoinRoomResult {
  playerId: string;
  playerToken: string;
  room: RoomView;
}

/** Intents a client sends. Convention: exactly (payload, ack). */
export interface ClientToServerEvents {
  ping: (payload: PingPayload, ack: (res: Ack<PongPayload>) => void) => void;

  // Host screen
  'room:create': (payload: EmptyPayload, ack: (res: Ack<CreateRoomResult>) => void) => void;
  'host:rejoin': (payload: HostRejoinPayload, ack: (res: Ack<RoomView>) => void) => void;
  'room:kick': (payload: KickPayload, ack: (res: Ack) => void) => void;

  // Phone
  'room:join': (payload: JoinRoomPayload, ack: (res: Ack<JoinRoomResult>) => void) => void;
  /** «سهرة بلا تلفزيون»: open a room with no host screen and sit in it as its first player (VIP). */
  'room:create-phones': (
    payload: CreatePhonesRoomPayload,
    ack: (res: Ack<JoinRoomResult>) => void,
  ) => void;
  'player:rejoin': (payload: PlayerRejoinPayload, ack: (res: Ack<RoomView>) => void) => void;
  /** Lobby: switch to another (free) character. */
  'player:character': (payload: CharacterPickPayload, ack: (res: Ack) => void) => void;
  'room:leave': (payload: EmptyPayload, ack: (res: Ack) => void) => void;
  'answer:submit': (payload: AnswerSubmitPayload, ack: (res: Ack) => void) => void;
  /** «مين الكذّاب؟»: what my question this round is about (one of the options offered). */
  'category:pick': (payload: CategoryPickPayload, ack: (res: Ack) => void) => void;
  'vote:cast': (payload: VoteCastPayload, ack: (res: Ack) => void) => void;
  /** «عن الشلّة»: this player's true fact, the part to hide, and their lie for it. */
  'fact:submit': (payload: FactSubmitPayload, ack: (res: Ack) => void) => void;
  /** Mafia: "I've seen my role". */
  'mafia:ready': (payload: EmptyPayload, ack: (res: Ack) => void) => void;
  /** Mafia: tonight's pick (kill, protect, ask about, or a villager's guess). */
  'mafia:night': (payload: MafiaNightPayload, ack: (res: Ack) => void) => void;
  /** Mafia: the day vote (a player, or MAFIA_NOBODY). */
  'mafia:vote': (payload: MafiaVotePayload, ack: (res: Ack) => void) => void;

  // Host screen or VIP phone
  'game:start': (payload: EmptyPayload, ack: (res: Ack) => void) => void;
  /** Lobby: pick the theme of the next game. */
  'room:theme': (payload: RoomThemePayload, ack: (res: Ack) => void) => void;
  /** Lobby: pick which game to play. */
  'room:mode': (payload: RoomModePayload, ack: (res: Ack) => void) => void;
  /** Lobby: «مين الكذّاب؟» from the built-in facts or the players' own. */
  'room:liar-source': (payload: RoomLiarSourcePayload, ack: (res: Ack) => void) => void;
  /** Mafia: end the discussion early and go to the vote. */
  'mafia:skip': (payload: EmptyPayload, ack: (res: Ack) => void) => void;
  /** GAME_OVER → back to the lobby with the same players, scores reset. */
  'game:restart': (payload: EmptyPayload, ack: (res: Ack) => void) => void;
}

/** Messages the server pushes. */
export interface ServerToClientEvents {
  /** Full room snapshot, sent to everyone in the room after every change. */
  'room:state': (room: RoomView) => void;
  /** This socket no longer holds its seat (kicked, or the seat was opened elsewhere). */
  'session:ended': (payload: { reason: SessionEndReason }) => void;
  /** This player's private view (their prompts, whether they may vote). Sent only to them. */
  'me:state': (me: MeView) => void;
  /** The AI host's latest line (host screen). Re-sent whole as it streams in. */
  'commentary:line': (line: CommentaryLine) => void;
}

/** Who a socket is, set by the server after a successful create/join/rejoin. */
export type SocketSession =
  { roomCode: string; role: 'host' } | { roomCode: string; role: 'player'; playerId: string };

export interface SocketData {
  session?: SocketSession;
}
