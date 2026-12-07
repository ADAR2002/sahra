import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@sahra/shared';

/** Returns an integer in [0, max). Injected so this stays pure and testable. */
export type RandomInt = (max: number) => number;

/** 20^4 = 160,000 possible codes. Uniqueness is enforced by the store (SET NX), not here. */
export function generateRoomCode(randomInt: RandomInt): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET.charAt(randomInt(ROOM_CODE_ALPHABET.length));
  }
  return code;
}
