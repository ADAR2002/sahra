import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * System prompts live in apps/server/prompts/<name>.v<N>.md, next to the code
 * but outside it: they get reviewed like code, and a wording change is a new
 * file (v2), never an edit in place. The version is part of every log line and
 * cache key, so packs written by an old prompt are never mixed with new ones.
 *
 * The same relative path works from src/ai (tests, dev) and dist/ai (build).
 */
const PROMPTS_DIR = fileURLToPath(new URL('../../prompts/', import.meta.url));

/** Which version of each prompt is live. Bump here after adding the new file. */
export const ACTIVE_PROMPTS = {
  packGenerator: 'pack-generator.v1',
  moderator: 'moderator.v1',
  triviaWriter: 'trivia-writer.v1',
  triviaChecker: 'trivia-checker.v1',
  host: 'host.v1',
  mafiaNarrator: 'mafia-narrator.v1',
} as const;

export type PromptKey = (typeof ACTIVE_PROMPTS)[keyof typeof ACTIVE_PROMPTS];

const cache = new Map<string, string>();

export function loadPrompt(key: PromptKey): string {
  let text = cache.get(key);
  if (text === undefined) {
    text = readFileSync(`${PROMPTS_DIR}${key}.md`, 'utf8').trim();
    cache.set(key, text);
  }
  return text;
}
