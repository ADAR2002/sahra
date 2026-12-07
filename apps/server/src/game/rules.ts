import { ROUND_COUNT, type RoundKind } from '@sahra/shared';

export interface RoundConfig {
  kind: RoundKind;
  multiplier: number;
}

/** Pairs ("كمّل المثل"), then "مين الكذّاب", then a final where everyone answers the same prompt. */
export const ROUNDS: readonly RoundConfig[] = [
  { kind: 'PAIRS', multiplier: 1 },
  { kind: 'LIAR', multiplier: 2 },
  { kind: 'FINAL', multiplier: 3 },
];

/** How many questions a LIAR round asks. */
export const LIAR_QUESTIONS = 2;
if (ROUNDS.length !== ROUND_COUNT) throw new Error('ROUNDS and ROUND_COUNT disagree');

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

export function roundConfig(round: number): RoundConfig {
  const config = ROUNDS[round - 1];
  if (!config) throw new Error(`No round ${round}`);
  return config;
}
