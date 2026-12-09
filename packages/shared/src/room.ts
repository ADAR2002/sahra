import type { PackSource, ThemeChoice, TriviaCategory } from './content.js';
import type { LiarSource } from './facts.js';
import type { MafiaMeView, MafiaView } from './mafia.js';
import type { GameMode } from './modes.js';

/** 20 letters: no vowels (avoids spelling words by accident) and no O/I/L (look like 0/1). */
export const ROOM_CODE_ALPHABET = 'BCDFGHJKMNPQRSTVWXYZ';
export const ROOM_CODE_LENGTH = 4;

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
export const NICKNAME_MAX_LENGTH = 12;

/** Max answer length in characters (code points, so emoji count as one). */
export const ANSWER_MAX_LENGTH = 60;

/**
 * Party («سهرة الضحك») and «مين الكذّاب؟» (same phases, different rounds):
 *   LOBBY → ROUND_INTRO → ANSWERING → (VOTING → MATCHUP_REVEAL)×N → ROUND_RESULTS
 *         → next ROUND_INTRO … → GAME_OVER → (play again) LOBBY
 * «مين الكذّاب؟» with built-in questions: after each ROUND_INTRO, players pick
 * what the round's questions are about (CATEGORY_PICK), then ANSWERING.
 * «مين الكذّاب؟ عن الشلّة» first lets everyone write a fact about themselves:
 *   LOBBY → FACT_WRITING → ROUND_INTRO → … (as above)
 * Mafia («مافيا الحارة»):
 *   LOBBY → MAFIA_ROLES → (MAFIA_NIGHT → MAFIA_DAWN → MAFIA_DISCUSSION → MAFIA_VOTE
 *         → MAFIA_VERDICT)… → GAME_OVER (whenever a side has won) → LOBBY
 */
export type RoomPhase =
  | 'LOBBY'
  | 'FACT_WRITING'
  | 'ROUND_INTRO'
  | 'CATEGORY_PICK'
  | 'ANSWERING'
  | 'VOTING'
  | 'MATCHUP_REVEAL'
  | 'ROUND_RESULTS'
  | 'MAFIA_ROLES'
  | 'MAFIA_NIGHT'
  | 'MAFIA_DAWN'
  | 'MAFIA_DISCUSSION'
  | 'MAFIA_VOTE'
  | 'MAFIA_VERDICT'
  | 'GAME_OVER';

/**
 * PAIRS: two players answer each prompt, the rest vote.
 * LIAR ("مين الكذّاب"): everyone writes a fake answer to a true-but-strange
 * question, then everyone hunts for the real answer among the fakes.
 * FINAL: everyone answers one prompt.
 */
export type RoundKind = 'PAIRS' | 'LIAR' | 'FINAL';

/** Where an answer on screen came from. Secret until the reveal. */
export type AnswerKind = 'PLAYER' | 'TRUTH' | 'DECOY';

/** What clients see about a player. Never contains tokens or socket ids. */
export interface PlayerView {
  id: string;
  nickname: string;
  /** Index into CHARACTERS (emoji, name, and avatar colour), unique within the room. */
  character: number;
  connected: boolean;
  isVip: boolean;
  score: number;
}

/** Snapshot of a room as broadcast to every client in it after each change. */
/**
 * Where the game is shown: 'TV' = a host screen everyone watches (opened from
 * /host); 'PHONES' = «سهرة بلا تلفزيون», every phone shows everything.
 */
export type RoomScreen = 'TV' | 'PHONES';

export interface RoomView {
  code: string;
  phase: RoomPhase;
  screen: RoomScreen;
  /** In join order. */
  players: PlayerView[];
  hostConnected: boolean;
  /** Increments on every change. Handy for debugging and spotting stale snapshots. */
  version: number;
  /** Server clock when this snapshot was built: lets clients correct their own clock for countdowns. */
  serverNow: number;
  /** When the current phase ends (server epoch ms), or null if it waits for people. */
  deadline: number | null;
  /** The theme picked in the lobby (used by the next game). */
  theme: ThemeChoice;
  /** Which game the room plays (picked in the lobby). */
  mode: GameMode;
  /** «مين الكذّاب؟»: built-in facts, or the players' own («عن الشلّة»). */
  liarSource: LiarSource;
  /** Party mode: null in the lobby. */
  game: GameView | null;
  /** Mafia mode: null in the lobby. */
  mafia: MafiaView | null;
}

export interface GameView {
  /** The prompt pack this game plays with. */
  pack: { title: string; source: PackSource };
  /** «عن الشلّة»: the questions are the players' own facts (false if it fell back to built-in ones). */
  groupFacts: boolean;
  /** 1-based. 0 while the players write their facts (FACT_WRITING), when roundCount is 0 too. */
  round: number;
  roundCount: number;
  roundKind: RoundKind;
  /** Points multiplier for this round (×1, ×2, ×3). */
  multiplier: number;
  /** ANSWERING: players who have answered all their prompts. FACT_WRITING: who wrote their fact. */
  answeredPlayerIds: string[];
  /** VOTING / MATCHUP_REVEAL: the prompt on screen. */
  matchup: MatchupView | null;
  /** 0-based index of the current matchup, and how many there are this round. */
  matchupIndex: number;
  matchupCount: number;
  /** ROUND_RESULTS / GAME_OVER: points earned this round, by player id. */
  roundPoints: Record<string, number> | null;
  /** CATEGORY_PICK: one per question of the round, in order. Null in other phases. */
  categoryPicks: CategoryPickView[] | null;
}

/** «مين الكذّاب؟»: a player picks what one question is about, from a few on offer. */
export interface CategoryPickView {
  pickerId: string;
  options: TriviaCategory[];
  /** Null until they pick (or time runs out). */
  choice: TriviaCategory | null;
}

export interface MatchupView {
  prompt: string;
  /** «عن الشلّة»: the player this fact is about (they wrote it). Null for built-in questions. */
  aboutPlayerId: string | null;
  /** What the question is about, when a player picked it. */
  category: TriviaCategory | null;
  /** Shuffled, so screen position doesn't give away who wrote what. */
  answers: AnswerView[];
  /** Who has voted (not for what) so the screen can show progress. */
  votedPlayerIds: string[];
  /** «مين الكذّاب؟», the last question: voters may bet on finding the truth (LIAR_BETS). */
  betting: boolean;
  voterCount: number;
  /** Filled in MATCHUP_REVEAL. */
  result: MatchupResultView | null;
}

export interface AnswerView {
  id: string;
  /** Null = the player didn't answer in time. */
  text: string | null;
  /** Authors and votes stay secret until the reveal. */
  reveal: AnswerReveal | null;
}

export interface AnswerReveal {
  /**
   * Who wrote it. Usually one player; in LIAR, players who wrote the same fake
   * share one card. Empty for the real answer and the AI's fake.
   */
  authorIds: string[];
  kind: AnswerKind;
  /** Who voted for it (in LIAR: who picked it as the truth). */
  voterIds: string[];
  /** What its authors earned from it (in LIAR, on the real answer: what each finder earned). */
  points: number;
}

export interface MatchupResultView {
  winnerAnswerId: string | null;
  /** The winner got every single vote. */
  sweep: boolean;
  /** Bets, settled: player id → +bet if they found the truth, -bet if fooled. Only those who bet. */
  bets: Record<string, number>;
  /** Only one answer came in, so nobody voted. */
  forfeit: boolean;
}

/** Private, per player: sent only to that player's socket. */
export interface MeView {
  playerId: string;
  /**
   * The phase this view was built for. room:state can arrive first: until the
   * two match, an empty `prompts` means "not here yet", not "nothing for you".
   */
  phase: RoomPhase;
  /** ANSWERING: the prompts this player must answer (empty otherwise). */
  prompts: {
    promptId: string;
    text: string;
    answer: string | null;
    /** «عن الشلّة»: whose fact this is. */
    aboutPlayerId: string | null;
    category: TriviaCategory | null;
  }[];
  /** VOTING: what this player may do. Null outside VOTING. */
  voting: {
    canVote: boolean;
    myVote: string | null;
    /** In FINAL everyone votes, but not for their own answer. */
    myAnswerId: string | null;
    /** What I bet with my vote (0 = nothing). */
    myBet: number;
  } | null;
  /** Mafia mode: this player's secret role and what they may do now. */
  mafia: MafiaMeView | null;
}

export type SessionEndReason = 'KICKED' | 'REPLACED' | 'ROOM_CLOSED';
