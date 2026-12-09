/**
 * Every client→server intent is answered through a Socket.IO acknowledgement
 * with this shape. The client never has to guess whether its intent was accepted.
 */
export type Ack<T = null> = { ok: true; data: T } | { ok: false; error: AckError };

export interface AckError {
  code: AckErrorCode;
  /** English, for developers/logs. The UI maps `code` to Arabic text. */
  message: string;
}

export type AckErrorCode =
  | 'VALIDATION_ERROR'
  | 'INTERNAL_ERROR'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'NAME_TAKEN'
  | 'GAME_ALREADY_STARTED'
  | 'NOT_ENOUGH_PLAYERS'
  | 'NOT_ALLOWED'
  | 'NOT_IN_ROOM'
  | 'ALREADY_IN_ROOM'
  | 'INVALID_SESSION'
  | 'WRONG_PHASE'
  | 'ALREADY_SUBMITTED'
  | 'ANSWER_BLOCKED'
  /** LIAR round: the "fake" a player wrote is actually the real answer. */
  | 'ANSWER_IS_TRUE'
  /** «عن الشلّة»: the hidden part isn't in the fact, or nothing else is left of it. */
  | 'FACT_INVALID'
  /** Lobby: someone else in the room already is that character. */
  | 'CHARACTER_TAKEN';

export const ok = <T>(data: T): Ack<T> => ({ ok: true, data });

export const fail = (code: AckErrorCode, message: string): Ack<never> => ({
  ok: false,
  error: { code, message },
});
