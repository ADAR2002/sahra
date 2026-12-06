import { describe, expect, it } from 'vitest';
import { pingPayloadSchema } from './schemas.js';

describe('pingPayloadSchema', () => {
  it('accepts a valid timestamp', () => {
    expect(pingPayloadSchema.parse({ sentAt: 1700000000000 })).toEqual({ sentAt: 1700000000000 });
  });

  it.each([{}, { sentAt: 'now' }, { sentAt: -1 }, { sentAt: 1.5 }, null])('rejects %j', (input) => {
    expect(pingPayloadSchema.safeParse(input).success).toBe(false);
  });
});
