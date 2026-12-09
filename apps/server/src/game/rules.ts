import type { GameMode, RoundKind } from '@sahra/shared';

export interface RoundConfig {
  kind: RoundKind;
  multiplier: number;
  /** LIAR rounds: how many trivia questions the round asks. */
  questions?: number;
}

/** The modes played in rounds of prompts and votes (Mafia has its own engine). */
export type RoundsMode = Exclude<GameMode, 'MAFIA'>;

/** «سهرة الضحك»: pairs ("كمّل المثل"), then «مين الكذّاب؟», then a final everyone answers. */
export const PARTY_ROUNDS: readonly RoundConfig[] = [
  { kind: 'PAIRS', multiplier: 1 },
  { kind: 'LIAR', multiplier: 2, questions: 2 },
  { kind: 'FINAL', multiplier: 3 },
];

/** «مين الكذّاب؟» on its own: two rounds of three questions, then one last question worth ×3. */
export const LIAR_ROUNDS: readonly RoundConfig[] = [
  { kind: 'LIAR', multiplier: 1, questions: 3 },
  { kind: 'LIAR', multiplier: 2, questions: 3 },
  { kind: 'LIAR', multiplier: 3, questions: 1 },
];

/**
 * «عن الشلّة»: one question per fact. The last one alone is worth ×3; the rest
 * are split over a ×1 round and a ×2 round (the first gets the odd one). Empty
 * rounds are dropped, so 2 facts play ×1 then ×3.
 */
export function groupRounds(facts: number): RoundConfig[] {
  if (facts <= 0) return [];
  const rest = facts - 1;
  const first = Math.ceil(rest / 2);
  const rounds: RoundConfig[] = [
    { kind: 'LIAR', multiplier: 1, questions: first },
    { kind: 'LIAR', multiplier: 2, questions: rest - first },
    { kind: 'LIAR', multiplier: 3, questions: 1 },
  ];
  return rounds.filter((r) => (r.questions ?? 0) > 0);
}

export function roundsFor(mode: RoundsMode): readonly RoundConfig[] {
  return mode === 'LIAR' ? LIAR_ROUNDS : PARTY_ROUNDS;
}

/** How many trivia questions a whole game of these rounds asks. */
export function triviaQuestionsIn(rounds: readonly RoundConfig[]): number {
  return rounds.reduce((sum, r) => sum + (r.kind === 'LIAR' ? (r.questions ?? 0) : 0), 0);
}

/** All multiplied by the round's multiplier. */
export const POINTS = {
  /** Per vote received. */
  VOTE: 100,
  /** Most votes (no tie), or the only answer in a forfeit. */
  WIN: 100,
  /** Every vote went to you (needs at least 2 votes). */
  SWEEP: 250,
} as const;

/** LIAR round, all multiplied by the round's multiplier. */
export const LIAR_POINTS = {
  /** You picked the real answer. */
  TRUTH: 200,
  /** Per player who picked your fake. */
  FOOLED: 100,
} as const;

/** One of the game's rounds (1-based; the current one by default). */
export function roundConfig(
  game: { rounds: readonly RoundConfig[]; round: number },
  round = game.round,
): RoundConfig {
  const config = game.rounds[round - 1];
  if (!config) throw new Error(`No round ${round}`);
  return config;
}
