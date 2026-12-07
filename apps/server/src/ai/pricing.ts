import type { LlmUsage } from './llm.types.js';

/** US$ per million tokens (Anthropic first-party API). Update when prices change. */
const PRICES: Record<string, { input: number; output: number }> = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-opus-5': { input: 5, output: 25 },
  'claude-opus-4-8': { input: 5, output: 25 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-sonnet-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  mock: { input: 0, output: 0 },
};

/**
 * Cost of one call in US$, or null for a model we have no price for.
 * Cache writes cost 1.25× input, cache reads 0.1× input. Thinking tokens are
 * already counted in outputTokens.
 */
export function costUsd(model: string, usage: LlmUsage): number | null {
  const price = PRICES[model];
  if (!price) return null;
  const input = usage.inputTokens + usage.cacheWriteTokens * 1.25 + usage.cacheReadTokens * 0.1;
  return (input * price.input + usage.outputTokens * price.output) / 1_000_000;
}
