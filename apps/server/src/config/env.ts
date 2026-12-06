import { z } from 'zod';

/**
 * Single source of truth for configuration. If anything is missing or malformed
 * the server refuses to boot and prints exactly what's wrong ("fail fast"),
 * instead of crashing later in the middle of a game.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  // 127.0.0.1, not "localhost": on Windows "localhost" may resolve to IPv6 ::1 first,
  // where WSL/Docker port relays can accept and then drop the connection.
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).default('redis://127.0.0.1:6390'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
