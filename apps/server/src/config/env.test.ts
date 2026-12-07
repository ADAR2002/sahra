import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.js';

describe('validateEnv', () => {
  it('applies defaults when nothing is set', () => {
    expect(validateEnv({})).toEqual({
      NODE_ENV: 'development',
      SERVER_PORT: 3000,
      REDIS_URL: 'redis://127.0.0.1:6390',
      REDIS_KEY_PREFIX: 'sahra:',
      ROOM_TTL_SECONDS: 7200,
      GAME_TIME_SCALE: 1,
      LLM_PROVIDER: 'off',
      LLM_MODEL: 'claude-opus-5-5',
      LLM_EFFORT: 'low',
      LLM_HOST_MODEL: 'claude-haiku-5-5',
      PACKS_PER_THEME: 3,
    });
  });

  it('coerces SERVER_PORT from a string (env vars are always strings)', () => {
    expect(validateEnv({ SERVER_PORT: '4000' }).SERVER_PORT).toBe(4000);
  });

  it('fails fast with a readable message on bad input', () => {
    expect(() => validateEnv({ SERVER_PORT: 'abc', REDIS_URL: 'http://nope' })).toThrow(
      /Invalid environment variables[\s\S]*SERVER_PORT[\s\S]*REDIS_URL/,
    );
  });
});
