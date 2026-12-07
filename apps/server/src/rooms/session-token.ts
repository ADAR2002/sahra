import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits, URL-safe. Given to the client once, never stored in plain text. */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * We store only the hash. If Redis contents ever leak, nobody can take over a seat.
 * (Plain SHA-256 is fine here: the token is random, so there's nothing to brute-force
 * the way there is with human passwords.)
 */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}
