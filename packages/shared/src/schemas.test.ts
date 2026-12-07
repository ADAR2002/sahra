import { describe, expect, it } from 'vitest';
import {
  answerSubmitPayloadSchema,
  answerTextSchema,
  nicknameSchema,
  pingPayloadSchema,
  roomCodeSchema,
  voteCastPayloadSchema,
} from './schemas.js';

describe('pingPayloadSchema', () => {
  it('accepts a valid timestamp', () => {
    expect(pingPayloadSchema.parse({ sentAt: 1700000000000 })).toEqual({ sentAt: 1700000000000 });
  });

  it.each([{}, { sentAt: 'now' }, { sentAt: -1 }, { sentAt: 1.5 }, null])('rejects %j', (input) => {
    expect(pingPayloadSchema.safeParse(input).success).toBe(false);
  });
});

describe('roomCodeSchema', () => {
  it('normalizes case and whitespace', () => {
    expect(roomCodeSchema.parse(' bcdf ')).toBe('BCDF');
  });

  it.each(['BCD', 'BCDFG', 'BCDO', 'BCDI', 'BCDL', 'ABCD', 'BC1D', 'بكدف'])(
    'rejects %s',
    (code) => {
      expect(roomCodeSchema.safeParse(code).success).toBe(false);
    },
  );
});

describe('nicknameSchema', () => {
  it('trims and collapses whitespace', () => {
    expect(nicknameSchema.parse('  أبو   صطيف ')).toBe('أبو صطيف');
  });

  it('counts characters, not UTF-16 units (emoji = 1)', () => {
    expect(nicknameSchema.safeParse('😀'.repeat(12)).success).toBe(true);
    expect(nicknameSchema.safeParse('😀'.repeat(13)).success).toBe(false);
  });

  it.each(['', '   ', 'a'.repeat(13)])('rejects %j', (name) => {
    expect(nicknameSchema.safeParse(name).success).toBe(false);
  });
});

describe('answerTextSchema', () => {
  it('trims and collapses whitespace', () => {
    expect(answerTextSchema.parse('  الدار   قبل  \n الجار ')).toBe('الدار قبل الجار');
  });

  it('allows up to 60 characters, counting emoji as one', () => {
    expect(answerTextSchema.safeParse('😂'.repeat(60)).success).toBe(true);
    expect(answerTextSchema.safeParse('😂'.repeat(61)).success).toBe(false);
  });

  it.each(['', '   \n '])('rejects blank %j', (text) => {
    expect(answerTextSchema.safeParse(text).success).toBe(false);
  });
});

describe('game intent payloads', () => {
  it('require short ids', () => {
    expect(answerSubmitPayloadSchema.safeParse({ promptId: 'abc', text: 'هلا' }).success).toBe(
      true,
    );
    expect(answerSubmitPayloadSchema.safeParse({ promptId: '', text: 'هلا' }).success).toBe(false);
    expect(voteCastPayloadSchema.safeParse({ answerId: 'x'.repeat(33) }).success).toBe(false);
  });
});
