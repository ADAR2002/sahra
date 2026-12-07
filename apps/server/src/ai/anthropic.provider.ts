import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import {
  LlmError,
  type LlmProvider,
  type LlmRequest,
  type LlmResponse,
  type LlmStreamRequest,
  type LlmStreamResult,
  type LlmUsage,
  NO_USAGE,
} from './llm.types.js';

export interface AnthropicProviderOptions {
  model: string;
  effort: 'low' | 'medium' | 'high';
}

/**
 * Claude through the official SDK.
 *
 * - Structured outputs: the API constrains the reply to `outputSchema`'s JSON shape
 *   while generating, so "valid JSON in the wrong shape" can't happen.
 * - Thinking is always on for this model family; `effort` is the dial.
 * - Server-side fallback: if the model declines a request for safety reasons, the
 *   API re-runs it on a fallback model inside the same call.
 * - Credentials come from the environment: an `ant auth login` profile or
 *   ANTHROPIC_API_KEY. Never from our config files.
 */
export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic';
  // The SDK retries rate limits and overloaded errors itself; one retry is enough
  // here because LlmService has its own retry on top.
  private readonly client = new Anthropic({ maxRetries: 1 });

  constructor(private readonly options: AnthropicProviderOptions) {}

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), request.timeoutMs);
    try {
      const response = await this.client.beta.messages.create(
        {
          model: this.options.model,
          max_tokens: request.maxTokens,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: request.system,
          messages: [{ role: 'user', content: request.user }],
          output_config: {
            effort: this.options.effort,
            format: betaZodOutputFormat(request.outputSchema),
          },
        },
        { signal: abort.signal, timeout: request.timeoutMs },
      );

      const usage = toUsage(response.usage);
      if (response.stop_reason === 'refusal') {
        const category = response.stop_details?.category ?? 'unknown';
        throw new LlmError('REFUSED', `declined (${category})`, usage, response.model);
      }
      if (response.stop_reason === 'max_tokens') {
        throw new LlmError('INVALID', 'reply was cut off (max_tokens)', usage, response.model);
      }
      const text = response.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('');
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        throw new LlmError('INVALID', 'reply is not JSON', usage, response.model);
      }
      return { data, model: response.model, usage };
    } catch (err) {
      throw toLlmError(err);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Live text (the AI host). Plain messages API, no structured output: the
   * reply is a sentence or two, shown word by word as it arrives.
   */
  async stream(
    request: LlmStreamRequest,
    onText: (delta: string) => void,
  ): Promise<LlmStreamResult> {
    const model = request.model ?? this.options.model;
    const stream = this.client.messages.stream(
      {
        model,
        max_tokens: request.maxTokens,
        system: request.system,
        messages: [{ role: 'user', content: request.user }],
        // Haiku can skip thinking entirely: the first word comes sooner. Opus 5.5
        // always thinks (disabling it is a 400), so it gets the lowest effort instead.
        ...(model.startsWith('claude-haiku')
          ? { thinking: { type: 'disabled' as const } }
          : { output_config: { effort: 'low' as const } }),
      },
      { signal: request.signal },
    );
    stream.on('text', (delta) => onText(delta));
    try {
      const message = await stream.finalMessage();
      const usage = toUsage(message.usage);
      if (message.stop_reason === 'refusal') {
        throw new LlmError('REFUSED', 'declined', usage, message.model);
      }
      const text = message.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('');
      return {
        text,
        model: message.model,
        usage,
        stop: message.stop_reason === 'max_tokens' ? 'max_tokens' : 'end',
      };
    } catch (err) {
      const error = toLlmError(err);
      // Stopped early: input tokens are known from the first event, the output
      // count only arrives at the end, so the logged cost is a lower bound.
      const partial = stream.currentMessage;
      throw new LlmError(
        error.kind,
        error.message,
        error.usage ?? (partial ? toUsage(partial.usage) : undefined),
        error.model ?? partial?.model,
      );
    }
  }
}

interface ApiUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

function toUsage(usage: ApiUsage): LlmUsage {
  return {
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
  };
}

// Most specific first: an abort and a connection timeout are both timeouts for us.
function toLlmError(err: unknown): LlmError {
  if (err instanceof LlmError) return err;
  if (err instanceof Anthropic.APIUserAbortError) return new LlmError('TIMEOUT', 'timed out');
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new LlmError('TIMEOUT', 'timed out');
  }
  if (err instanceof Anthropic.AuthenticationError) {
    return new LlmError('API', 'not signed in: run `ant auth login` or set ANTHROPIC_API_KEY');
  }
  if (err instanceof Anthropic.APIError) {
    return new LlmError('API', `${err.status ?? 'network'}: ${err.message}`);
  }
  if (err instanceof Anthropic.AnthropicError) {
    // e.g. no credentials found at all.
    return new LlmError('API', err.message, NO_USAGE);
  }
  return new LlmError('API', err instanceof Error ? err.message : String(err));
}
