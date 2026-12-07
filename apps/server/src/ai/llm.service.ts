import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { z } from 'zod';
import {
  LLM_PROVIDER,
  LlmError,
  type LlmErrorKind,
  type LlmProvider,
  type LlmStreamResult,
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

export interface LlmStreamTask {
  promptKey: PromptKey;
  user: string;
  input: unknown;
  scope: string;
  maxTokens: number;
  /** Overrides the provider's default model. */
  model?: string;
  /** No text at all by then: give up (TIMEOUT). */
  firstTextMs: number;
  /** Not finished by then: give up (TIMEOUT). */
  totalMs: number;
  /** The caller's own stop button. Aborting ends the call with CANCELLED. */
  signal?: AbortSignal;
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

  /**
   * Live text, passed to `onText` as it arrives. Unlike run(): no retry (by the
   * time a retry answered, the moment would be over), and two clocks: one for
   * the first word, one for the whole reply. Any stop aborts the request, so
   * the model stops writing (and billing) too.
   */
  async stream(task: LlmStreamTask, onText: (delta: string) => void): Promise<LlmStreamResult> {
    const provider = this.provider;
    if (!provider) throw new LlmError('API', 'LLM is off (LLM_PROVIDER=off)');

    const abort = new AbortController();
    // The first reason to stop wins; the provider's own error is just its echo.
    // (An object, because TypeScript can't see assignments made inside callbacks.)
    const stopped: { reason: LlmError | null } = { reason: null };
    const stop = (reason: LlmError) => {
      stopped.reason ??= reason;
      abort.abort();
    };
    const onCallerAbort = () => stop(new LlmError('CANCELLED', 'stopped by the caller'));
    if (task.signal?.aborted) onCallerAbort();
    task.signal?.addEventListener('abort', onCallerAbort, { once: true });
    const firstTimer = setTimeout(
      () => stop(new LlmError('TIMEOUT', `no text after ${task.firstTextMs}ms`)),
      task.firstTextMs,
    );
    const totalTimer = setTimeout(
      () => stop(new LlmError('TIMEOUT', `not finished after ${task.totalMs}ms`)),
      task.totalMs,
    );

    const started = Date.now();
    const record = (ok: boolean, model: string, usage = NO_USAGE) =>
      this.usage.record({
        scope: task.scope,
        promptKey: task.promptKey,
        model,
        usage,
        ms: Date.now() - started,
        ok,
      });

    try {
      const result = await withTimeout(
        provider.stream(
          {
            promptKey: task.promptKey,
            system: loadPrompt(task.promptKey),
            user: task.user,
            input: task.input,
            maxTokens: task.maxTokens,
            model: task.model,
            signal: abort.signal,
          },
          (delta) => {
            if (abort.signal.aborted) return; // too late: we already moved on
            clearTimeout(firstTimer);
            onText(delta);
          },
        ),
        task.totalMs + 2_000,
      );
      if (stopped.reason) throw stopped.reason; // a provider that finished despite the abort
      await record(true, result.model, result.usage);
      return result;
    } catch (err) {
      const raw =
        err instanceof LlmError
          ? err
          : new LlmError('API', err instanceof Error ? err.message : String(err));
      const reason = stopped.reason ?? raw;
      const error = new LlmError(reason.kind, reason.message, raw.usage, raw.model);
      await record(false, error.model ?? 'unknown', error.usage);
      this.logger.warn(`${task.promptKey} stream stopped (${error.kind}: ${error.message})`);
      throw error;
    } finally {
      clearTimeout(firstTimer);
      clearTimeout(totalTimer);
      task.signal?.removeEventListener('abort', onCallerAbort);
    }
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
