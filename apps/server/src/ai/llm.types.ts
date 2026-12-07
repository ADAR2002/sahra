import type { z } from 'zod';

/**
 * The one door to a language model. Game code asks for typed JSON and never
 * knows (or cares) which provider answered: Claude in production, a scripted
 * fake in tests.
 */
export interface LlmProvider {
  readonly name: string;
  complete(request: LlmRequest): Promise<LlmResponse>;
  /**
   * Plain text, passed to `onText` piece by piece as the model writes it.
   * Resolves with the whole reply; rejects with an LlmError (also when
   * `request.signal` aborts it).
   */
  stream(request: LlmStreamRequest, onText: (delta: string) => void): Promise<LlmStreamResult>;
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');

export interface LlmRequest {
  /** Which versioned system prompt this is, e.g. "pack-generator.v1". Logged and cached by. */
  promptKey: string;
  system: string;
  user: string;
  /**
   * The JSON shape the model must return. Kept simple on purpose: the API
   * enforces it while generating; our own stricter rules run afterwards.
   */
  outputSchema: z.ZodType;
  /** Structured copy of what's in `user`. Only fakes read it (a real model reads `user`). */
  input: unknown;
  maxTokens: number;
  timeoutMs: number;
}

export interface LlmStreamRequest {
  promptKey: string;
  system: string;
  user: string;
  /** Structured copy of what's in `user`. Only fakes read it. */
  input: unknown;
  maxTokens: number;
  /** Overrides the provider's default model, e.g. a faster one for live lines. */
  model?: string;
  /** Aborting stops the model at once (and stops the billing). */
  signal: AbortSignal;
}

export interface LlmStreamResult {
  text: string;
  model: string;
  usage: LlmUsage;
  /** 'max_tokens' = the reply was cut off by the token limit. */
  stop: 'end' | 'max_tokens';
}

export interface LlmResponse {
  /** Parsed JSON, not yet checked by our own rules. */
  data: unknown;
  /** The model that actually answered (a fallback model may have stepped in). */
  model: string;
  usage: LlmUsage;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
}

export type LlmErrorKind =
  /** Took longer than the request's timeoutMs. */
  | 'TIMEOUT'
  /** The model declined (safety). Retrying the same request won't help. */
  | 'REFUSED'
  /** Answered, but not in the shape or quality we need. */
  | 'INVALID'
  /** Network, auth, rate limit, server error. */
  | 'API'
  /** We stopped it ourselves (e.g. a streamed reply tripped the word filter). */
  | 'CANCELLED';

export class LlmError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    /** Tokens already spent before failing (still billed). */
    readonly usage?: LlmUsage,
    readonly model?: string,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

export const NO_USAGE: LlmUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheWriteTokens: 0,
  cacheReadTokens: 0,
};
