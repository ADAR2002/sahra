/**
 * «الحكواتي», the AI host: a line or two on the host screen between rounds
 * and at the end of the game. In Mafia it narrates each dawn, each verdict
 * and the end.
 */
export type CommentaryMoment =
  'ROUND_END' | 'GAME_OVER' | 'MAFIA_DAWN' | 'MAFIA_VERDICT' | 'MAFIA_OVER';

/** Hard cap on what the host screen shows, whatever the model writes. */
export const COMMENTARY_MAX_CHARS = 160;

/**
 * One line, sent whole every time it grows (not as deltas): a client that
 * missed an update just shows the newer text, and order never matters.
 */
export interface CommentaryLine {
  id: string;
  moment: CommentaryMoment;
  /** The round it is about (GAME_OVER: the last round; Mafia: the night). */
  round: number;
  /** The text so far. Empty while the host is still "thinking". */
  text: string;
  /** False while still streaming. */
  done: boolean;
  /** 'ai' = written by the model, 'fallback' = a ready-made line. */
  source: 'ai' | 'fallback';
}
