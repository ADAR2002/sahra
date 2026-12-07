import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { z } from 'zod';
import {
  LLM_PROVIDER,
  LlmError,
  type LlmErrorKind,
  type LlmProvider,
  NO_USAGE,
} from './llm.types.js';
import { type PromptKey, loadPrompt } from './prompt-registry.js';
import { UsageLog } from './usage-log.js';

export interface LlmTask<T> {
  promptKey: PromptKey;
  /** The user message: the actual request, built from `input`. */
  user: string;
  input: unknown;
  /** Loose shape the API enforces while generating. */
  outputSchema: z.ZodType;
  /** Our strict rules, checked after. Failing them counts as INVALID (retried once). */
  schema: z.ZodType<T>;
  /** Who to bill in the usage totals, e.g. "packs:family". */
  scope: string;
  maxTokens?: number;
  timeoutMs?: number;
}

/** Retrying these may help: the model is random, the network is flaky. */
const RETRYABLE: ReadonlySet<LlmErrorKind> = new Set(['INVALID', 'TIMEOUT']);
const ATTEMPTS = 2;

/**
 * Everything around a model call that every feature needs: the system prompt
 * by version, a hard time limit, strict validation of the reply, one retry,
 * and cost logging. Callers get typed data or an LlmError, and choose their
 * own fallback (for packs: the static pack).
 */
@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);

  constructor(
    // null when LLM_PROVIDER=off.
    @Optional() @Inject(LLM_PROVIDER) private readonly provider: LlmProvider | null,
    private readonly usage: UsageLog,
  ) {}

  get enabled(): boolean {
    return this.provider != null;
  }

  async run<T>(task: LlmTask<T>): Promise<T> {
    const provider = this.provider;
    if (!provider) throw new LlmError('API', 'LLM is off (LLM_PROVIDER=off)');
    const system = loadPrompt(task.promptKey);
    const timeoutMs = task.timeoutMs ?? 90_000;

    let lastError = new LlmError('API', 'no attempt made');
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      const started = Date.now();
      let error: LlmError;
      try {
        const response = await withTimeout(
          provider.complete({
            promptKey: task.promptKey,
            system,
            user: task.user,
            outputSchema: task.outputSchema,
            input: task.input,
            maxTokens: task.maxTokens ?? 16_000,
            timeoutMs,
          }),
          // A little slack so the provider's own (cleaner) timeout normally wins.
          timeoutMs + 2_000,
        );
        const parsed = task.schema.safeParse(response.data);
        await this.usage.record({
          scope: task.scope,
          promptKey: task.promptKey,
          model: response.model,
          usage: response.usage,
          ms: Date.now() - started,
          ok: parsed.success,
        });
        if (parsed.success) return parsed.data;
        error = new LlmError('INVALID', `reply failed validation: ${describeIssues(parsed.error)}`);
      } catch (err) {
        error =
          err instanceof LlmError
            ? err
            : new LlmError('API', err instanceof Error ? err.message : String(err));
        await this.usage.record({
          scope: task.scope,
          promptKey: task.promptKey,
          model: error.model ?? 'unknown',
          usage: error.usage ?? NO_USAGE,
          ms: Date.now() - started,
          ok: false,
        });
      }
      lastError = error;
      const retry = attempt < ATTEMPTS && RETRYABLE.has(error.kind);
      this.logger.warn(
        `${task.promptKey} attempt ${attempt} failed (${error.kind}: ${error.message.slice(0, 300)})` +
          (retry ? ', retrying' : ''),
      );
      if (!retry) break;
    }
    throw lastError;
  }
}

/** Belt and braces: whatever the provider does, we stop waiting after `ms`. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new LlmError('TIMEOUT', `no reply after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** "prompts: Too small; title: Required" — one line for the logs. */
function describeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
}
