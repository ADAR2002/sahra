import { z } from 'zod';

/**
 * Single source of truth for configuration. If anything is missing or malformed
 * the server refuses to boot and prints exactly what's wrong ("fail fast"),
 * instead of crashing later in the middle of a game.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Not plain "PORT": tools (and the dev preview) set PORT for the WEB app, and in a
  // monorepo that runs both, a generic name makes the server grab the wrong port.
  SERVER_PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  // 127.0.0.1, not "localhost": on Windows "localhost" may resolve to IPv6 ::1 first,
  // where WSL/Docker port relays can accept and then drop the connection.
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).default('redis://127.0.0.1:6390'),
  REDIS_KEY_PREFIX: z.string().default('sahra:'),
  /** A room expires this long after its LAST change (every write refreshes it). */
  ROOM_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(2 * 60 * 60),
  /** Multiplies every phase duration. 1 = normal; tests use ~0.05 to play a game in seconds. */
  GAME_TIME_SCALE: z.coerce.number().positive().max(10).default(1),

  /**
   * Who writes prompt packs:
   *   off       = nobody: every game uses the built-in static pack (default, free)
   *   mock      = a fake, deterministic AI (tests, trying the pipeline offline)
   *   anthropic = Claude. Credentials: `ant auth login`, or ANTHROPIC_API_KEY
   */
  LLM_PROVIDER: z.enum(['off', 'mock', 'anthropic']).default('off'),
  LLM_MODEL: z.string().min(1).default('claude-opus-5-5'),
  /** How hard the model thinks. Writing short prompts doesn't need much. */
  LLM_EFFORT: z.enum(['low', 'medium', 'high']).default('low'),
  /**
   * The AI host's live lines between rounds. A small, fast model: the line is
   * a sentence or two and must start appearing within a second or two.
   */
  LLM_HOST_MODEL: z.string().min(1).default('claude-haiku-5-5'),
  /** Keep at least this many AI packs ready per theme. */
  PACKS_PER_THEME: z.coerce.number().int().min(1).max(20).default(3),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
