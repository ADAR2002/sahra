import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.js';

describe('validateEnv', () => {
  it('applies defaults when nothing is set', () => {
    expect(validateEnv({})).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      REDIS_URL: 'redis://127.0.0.1:6390',
    });
  });

  it('coerces PORT from a string (env vars are always strings)', () => {
    expect(validateEnv({ PORT: '4000' }).PORT).toBe(4000);
  });

  it('fails fast with a readable message on bad input', () => {
    expect(() => validateEnv({ PORT: 'abc', REDIS_URL: 'http://nope' })).toThrow(
      /Invalid environment variables[\s\S]*PORT[\s\S]*REDIS_URL/,
    );
  });
});
