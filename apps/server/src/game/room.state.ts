import type {
  DawnOutcome,
  GameMode,
  LiarSource,
  MafiaRole,
  MafiaTeam,
  RoomPhase,
  SessionEndReason,
  RoomScreen,
  ThemeChoice,
  TriviaCategory,
} from '@sahra/shared';
import type { PackSource } from '@sahra/shared';
import type { PromptCard, PromptPack, TriviaCard, TriviaPack } from './content.js';
import type { CommentaryFacts } from './commentary.js';
import type { RoundConfig } from './rules.js';
import type { MatchupResult } from './scoring.js';
import type { Timings } from './timings.js';

/**
 * Bump when RoomState's shape changes incompatibly. Rooms saved by an older
 * server are then treated as expired instead of crashing the new code.
 * (2 = Phase 2: deadline, game, scores. 3 = Phase 3: theme, usedPackIds.
 *  4 = Phase 4: LIAR round, trivia deck, answers with several authors.
 *  5 = Mafia: mode, mafia.
 *  6 = «مين الكذّاب؟» mode: the game's rounds, trivia title, askedTrivia.
 *  7 = askedTrivia → askedContent (prompts too).
 *  8 = «عن الشلّة»: liarSource, the players' facts, questions about a player.
 *  9 = picking categories: pickerIndex, categoryPicks, a category per prompt.
 * 10 = bets on the last «مين الكذّاب؟» question: MatchupState.bets.
 * 11 = «سهرة بلا تلفزيون»: screen.
 * 12 = character pick: PlayerState.character replaces color.)
 */
export const ROOM_SCHEMA = 12;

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
  /** 'PHONES' = «سهرة بلا تلفزيون»: no host screen, ever; the VIP runs the room. */
  screen: RoomScreen;
  /** When the current phase ends (epoch ms), or null if it waits for people. */
  deadline: number | null;
  /** Which game the room plays: picked in the lobby. */
  mode: GameMode;
  /** «مين الكذّاب؟»: built-in facts, or the players' own («عن الشلّة»). */
  liarSource: LiarSource;
  /** The game of the round-based modes (party, «مين الكذّاب؟»). Null in the lobby. */
  game: GameState | null;
  /** Mafia mode's game. Null in the lobby. */
  mafia: MafiaState | null;
  theme: ThemeChoice;
  /** Packs this room already played, so "play again" gets fresh prompts. */
  usedPackIds: string[];
  /**
   * Prompts and trivia questions this room has already played ("packId/itemId"),
   * so "play again" deals new ones first, even from the same pack.
   */
  askedContent: string[];
  createdAt: number;
  updatedAt: number;
  version: number;
}

export interface PlayerState {
  id: string;
  nickname: string;
  /** Index into CHARACTERS: unique within the room, picked in the lobby. */
  character: number;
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
  /** Same idea for the LIAR rounds' questions (the room's unasked ones first). */
  triviaPackId: string;
  triviaTitle: string;
  triviaSource: PackSource;
  triviaDeck: TriviaCard[];
  triviaIndex: number;
  /**
   * «عن الشلّة»: the facts players wrote, in the order they came in. Null when
   * the game plays built-in questions (or nobody wrote one in time).
   */
  facts: PlayerFact[] | null;
  /**
   * This game's rounds, fixed at the start (they depend on the mode). «عن الشلّة»:
   * empty until the facts are in, then sized to how many there are.
   */
  rounds: RoundConfig[];
  /** 1-based. 0 while the players write their facts. */
  round: number;
  /** This round's prompts and who must answer each. */
  prompts: RoundPrompt[];
  submissions: Submission[];
  /** Built when answering ends: one per prompt that got at least one answer. */
  matchups: MatchupState[];
  matchupIndex: number;
  /** Points earned this round, by player id. */
  roundPoints: Record<string, number>;
  /** «مين الكذّاب؟»: who picks the next category (an index that walks around the players). */
  pickerIndex: number;
  /** CATEGORY_PICK: this round's picks, one per question, in order. Empty if nobody picks. */
  categoryPicks: CategoryPick[];
}

export interface CategoryPick {
  pickerId: string;
  /** What they were offered: only these may be picked. */
  options: TriviaCategory[];
  choice: TriviaCategory | null;
}

/** «عن الشلّة»: one player's true fact, already blanked. Secret until it's played. */
export interface PlayerFact {
  id: string;
  ownerId: string;
  /** The sentence with the hidden part swapped for the blank. */
  question: string;
  /** The hidden part: the real answer. */
  answer: string;
  /** The owner's lie, which takes the built-in fake's place. */
  fake: string;
}

export interface RoundPrompt {
  id: string;
  text: string;
  authorIds: string[];
  /**
   * LIAR round only: the real answer and the fake that isn't a player's. Never
   * sent to clients before the reveal. «عن الشلّة»: the fake is the owner's lie.
   */
  truth: { answer: string; alternates: string[]; decoy: string } | null;
  /** «عن الشلّة»: whose fact this is. They don't write a lie for it or vote on it. */
  ownerId: string | null;
  /** What it's about, if the question was picked by category. */
  category: TriviaCategory | null;
}

export interface Submission {
  promptId: string;
  authorId: string;
  text: string;
}

export interface MatchupState {
  promptId: string;
  prompt: string;
  /** «عن الشلّة»: whose fact this is (see RoundPrompt). */
  ownerId: string | null;
  category: TriviaCategory | null;
  /** Shuffled. PAIRS keeps a missing answer as text: null (shown as "didn't answer"). */
  answers: MatchupAnswer[];
  /** Who may vote. */
  voterIds: string[];
  /** Voter id → answer id. */
  votes: Record<string, string>;
  /**
   * «مين الكذّاب؟», the game's last question: voter id → what they bet on
   * finding the truth (0 = no bet). Null when this matchup takes no bets.
   */
  bets: Record<string, number> | null;
  result: MatchupResult | null;
}

export interface MatchupAnswer {
  id: string;
  /** One player, except in LIAR: players who wrote the same fake share it; the truth and the AI's fake have none. */
  authorIds: string[];
  kind: 'PLAYER' | 'TRUTH' | 'DECOY';
  text: string | null;
}

/** «مافيا الحارة». Every role lives here, so this NEVER goes to clients as is (see room.view.ts). */
export interface MafiaState {
  /** 1-based: night N, then day N. */
  night: number;
  /** Player id → secret role. Dealt once, at the start. */
  roles: Record<string, MafiaRole>;
  aliveIds: string[];
  /** MAFIA_ROLES: who has looked at their role. */
  readyIds: string[];
  /** MAFIA_NIGHT: player id → who they picked. The mafia may change their minds. */
  picks: Record<string, string>;
  /** The doctor can't protect the same player two nights running. */
  lastSavedId: string | null;
  /** The detective's answers so far. */
  checks: { targetId: string; isMafia: boolean }[];
  /** What the last night did (shown from dawn until the next night). */
  dawn: { outcome: DawnOutcome; killedId: string | null } | null;
  /** MAFIA_VOTE: voter id → player id or MAFIA_NOBODY. Secret until the verdict. */
  votes: Record<string, string>;
  verdict: { outId: string | null; votes: Record<string, string> } | null;
  winner: MafiaTeam | null;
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
      /** The character this phone asked for (its last one); taken → the first free. */
      character?: number;
    }
  | { type: 'PLAYER_REJOINED'; playerId: string; tokenHash: string; socketId: string }
  | { type: 'HOST_REJOINED'; tokenHash: string; socketId: string }
  | { type: 'SOCKET_DISCONNECTED'; socketId: string }
  | { type: 'PLAYER_LEFT'; playerId: string }
  | { type: 'PLAYER_KICKED'; actor: Actor; playerId: string }
  | {
      type: 'GAME_STARTED';
      actor: Actor;
      seed: number;
      pack: PromptPack;
      /** Questions for the LIAR rounds. */
      trivia: TriviaPack;
    }
  | { type: 'ANSWER_SUBMITTED'; playerId: string; promptId: string; text: string }
  | { type: 'CATEGORY_PICKED'; playerId: string; category: TriviaCategory }
  /** «عن الشلّة»: a player's fact (whole sentence), the part to hide, and their lie for it. */
  | { type: 'FACT_SUBMITTED'; playerId: string; text: string; hidden: string; fake: string }
  | { type: 'VOTE_CAST'; playerId: string; answerId: string; bet?: number }
  /** A phase timer fired. Ignored unless `deadline` is still the room's current one. */
  | { type: 'DEADLINE_REACHED'; deadline: number }
  | { type: 'GAME_RESTARTED'; actor: Actor }
  | { type: 'THEME_SELECTED'; actor: Actor; theme: ThemeChoice }
  /** Lobby: a player becomes another (free) character. */
  | { type: 'CHARACTER_PICKED'; playerId: string; character: number }
  | { type: 'MODE_SELECTED'; actor: Actor; mode: GameMode }
  | { type: 'LIAR_SOURCE_SELECTED'; actor: Actor; source: LiarSource }
  /** Mafia: deal the roles (the shell rolls the seed, like GAME_STARTED). */
  | { type: 'MAFIA_STARTED'; actor: Actor; seed: number }
  | { type: 'MAFIA_READY'; playerId: string }
  | { type: 'MAFIA_NIGHT_PICK'; playerId: string; targetId: string }
  | { type: 'MAFIA_VOTE_CAST'; playerId: string; targetId: string }
  | { type: 'MAFIA_DISCUSSION_SKIPPED'; actor: Actor };

/**
 * Side effects the reducer *asks for* but doesn't perform (it does no I/O).
 * The gateway carries them out. "Functional core, imperative shell."
 */
export type RoomEffect =
  | { type: 'END_SESSION'; socketId: string; reason: SessionEndReason }
  /** Time for the AI host to say something about the game so far. */
  | { type: 'COMMENTARY'; facts: CommentaryFacts };

export interface RoomContext {
  now: number;
  /** Defaults to DEFAULT_TIMINGS. */
  timings?: Timings;
}
