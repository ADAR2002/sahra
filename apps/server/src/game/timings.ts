/** How long each timed phase lasts. Phases not listed (LOBBY, GAME_OVER) wait for people. */
export interface Timings {
  roundIntroMs: number;
  answeringMs: number;
  /** The final round has one prompt but it's worth ×3: a bit more time to think. */
  finalAnsweringMs: number;
  /** LIAR: write a fake for each of the round's questions: a base, plus this much per question. */
  liarAnsweringBaseMs: number;
  liarAnsweringPerQuestionMs: number;
  /** «مين الكذّاب؟»: this round's pickers choose what their question is about. */
  categoryPickMs: number;
  /** «عن الشلّة»: everyone writes a fact about themselves, the part to hide, and a lie. */
  factWritingMs: number;
  votingMs: number;
  /** «مين الكذّاب؟»: extra time to vote when there's a bet to decide too. */
  betVotingExtraMs: number;
  /** …and to take in who won and lost their bets at the reveal. */
  betRevealExtraMs: number;
  revealMs: number;
  /** LIAR reveals more: every fake, who fell for it, then the truth. */
  liarRevealMs: number;
  roundResultsMs: number;
  /** Mafia: everyone peeks at their role (ends early once all have). */
  mafiaRolesMs: number;
  mafiaNightMs: number;
  mafiaDawnMs: number;
  /** The room argues out loud; the host or VIP can cut it short. */
  mafiaDiscussionMs: number;
  mafiaVoteMs: number;
  mafiaVerdictMs: number;
}

export const DEFAULT_TIMINGS: Timings = {
  roundIntroMs: 4_000,
  answeringMs: 60_000,
  finalAnsweringMs: 75_000,
  // 1 question: 30s, 2: 45s, 3: 60s.
  liarAnsweringBaseMs: 15_000,
  liarAnsweringPerQuestionMs: 15_000,
  categoryPickMs: 12_000,
  factWritingMs: 120_000,
  votingMs: 20_000,
  betVotingExtraMs: 5_000,
  betRevealExtraMs: 4_000,
  revealMs: 6_000,
  liarRevealMs: 10_000,
  roundResultsMs: 8_000,
  mafiaRolesMs: 60_000,
  mafiaNightMs: 45_000,
  mafiaDawnMs: 9_000,
  mafiaDiscussionMs: 120_000,
  mafiaVoteMs: 30_000,
  mafiaVerdictMs: 9_000,
};

/** Speeds the whole game up or down (GAME_TIME_SCALE). Tests run at ~0.05 = 20× faster. */
export function scaleTimings(timings: Timings, scale: number): Timings {
  const scaled = {} as Timings;
  for (const key of Object.keys(timings) as (keyof Timings)[]) {
    scaled[key] = Math.max(1, Math.round(timings[key] * scale));
  }
  return scaled;
}
