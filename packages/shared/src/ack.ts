/**
 * Every client→server intent is answered through a Socket.IO acknowledgement
 * with this shape. The client never has to guess whether its intent was accepted.
 */
export type Ack<T = void> = { ok: true; data: T } | { ok: false; error: AckError };

export interface AckError {
  code: AckErrorCode;
  message: string;
}

export type AckErrorCode = 'VALIDATION_ERROR' | 'INTERNAL_ERROR';

export const ok = <T>(data: T): Ack<T> => ({ ok: true, data });

export const fail = (code: AckErrorCode, message: string): Ack<never> => ({
  ok: false,
  error: { code, message },
});
