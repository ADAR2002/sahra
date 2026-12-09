import type { AckErrorCode } from '@sahra/shared';

/** Rule violations the reducer can report. A subset of the wire error codes. */
export type GameErrorCode = Extract<
  AckErrorCode,
  | 'ROOM_FULL'
  | 'NAME_TAKEN'
  | 'GAME_ALREADY_STARTED'
  | 'NOT_ENOUGH_PLAYERS'
  | 'NOT_ALLOWED'
  | 'NOT_IN_ROOM'
  | 'INVALID_SESSION'
  | 'WRONG_PHASE'
  | 'ALREADY_SUBMITTED'
  | 'ANSWER_IS_TRUE'
  | 'FACT_INVALID'
  | 'CHARACTER_TAKEN'
>;

export interface GameError {
  code: GameErrorCode;
  message: string;
}

export const gameError = (code: GameErrorCode, message: string): GameError => ({ code, message });
