import { ROOM_CODE_ALPHABET, roomCodeSchema } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { generateRoomCode } from './room-code.js';

describe('generateRoomCode', () => {
  it('maps random indexes onto the alphabet', () => {
    const indexes = [0, 1, 2, 19];
    expect(generateRoomCode(() => indexes.shift()!)).toBe('BCDZ');
  });

  it('always produces codes the join schema accepts', () => {
    let seed = 42;
    const lcg = (max: number) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % max;
    for (let i = 0; i < 1000; i++) {
      expect(roomCodeSchema.safeParse(generateRoomCode(lcg)).success).toBe(true);
    }
  });

  it('never uses confusing letters or vowels', () => {
    expect(ROOM_CODE_ALPHABET).not.toMatch(/[AEIOUL]/);
    expect(ROOM_CODE_ALPHABET).toHaveLength(20);
  });
});
