import {
  LlmError,
  type LlmErrorKind,
  type LlmProvider,
  type LlmRequest,
  type LlmResponse,
} from './llm.types.js';

const USAGE = { inputTokens: 1000, outputTokens: 500, cacheWriteTokens: 0, cacheReadTokens: 0 };

/** One scripted reply. Tests queue these to rehearse failures. */
export type MockStep =
  | { data: unknown; delayMs?: number }
  | { error: LlmErrorKind; delayMs?: number }
  /** Never answers: only the caller's timeout ends it. */
  | { hang: true };

type Responder = (request: LlmRequest) => unknown;

/**
 * A fake model: deterministic, free, instant. Each prompt has a default
 * responder that returns plausible data; tests can queue scripted steps
 * (bad JSON, timeouts, refusals) that are used first, in order.
 */
export class MockLlmProvider implements LlmProvider {
  readonly name = 'mock';
  readonly calls: LlmRequest[] = [];
  private readonly queues = new Map<string, MockStep[]>();
  private readonly responders = new Map<string, Responder>();

  /** promptName = the key without its version: "pack-generator", "moderator". */
  respond(promptName: string, responder: Responder): this {
    this.responders.set(promptName, responder);
    return this;
  }

  enqueue(promptName: string, ...steps: MockStep[]): this {
    this.queues.set(promptName, [...(this.queues.get(promptName) ?? []), ...steps]);
    return this;
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    this.calls.push(request);
    const name = request.promptKey.replace(/\.v\d+$/, '');
    const step = this.queues.get(name)?.shift();

    if (step && 'hang' in step) {
      // Fail like a real timeout would, once the caller's budget is spent.
      await sleep(request.timeoutMs);
      throw new LlmError('TIMEOUT', 'mock hung');
    }
    await sleep(step?.delayMs ?? 1);
    if (step && 'error' in step)
      throw new LlmError(step.error, `mock ${step.error}`, USAGE, 'mock');
    if (step) return { data: step.data, model: 'mock', usage: USAGE };

    const responder = this.responders.get(name);
    if (!responder) throw new LlmError('API', `mock has no responder for ${name}`);
    return { data: responder(request), model: 'mock', usage: USAGE };
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Text containing this marker is rejected by the mock moderator. */
export const MOCK_FLAG = '[[flag]]';

/**
 * A mock with sensible defaults for our two prompts, so the whole pipeline
 * runs offline (LLM_PROVIDER=mock). Its prompts are labelled "تجريبي" so
 * nobody mistakes them for real content.
 */
export function createMockLlm(): MockLlmProvider {
  // Numbered across calls, so every pack is new (the generator drops repeats).
  let next = 1;
  return new MockLlmProvider()
    .respond('pack-generator', (request) => {
      const { themeTitle, count } = request.input as { themeTitle: string; count: number };
      return {
        title: `تجريبي: ${themeTitle}`,
        prompts: Array.from({ length: count }, () => `سؤال تجريبي ${next++} عن ${themeTitle}: ___`),
      };
    })
    .respond('trivia-writer', (request) => {
      const { count } = request.input as { count: number };
      return {
        title: 'تجريبي: مين الكذّاب',
        questions: Array.from({ length: count }, () => {
          const n = next++;
          return {
            question: `سؤال تجريبي ${n}: الجواب هو ___`,
            answer: `صح ${n}`,
            alternates: [],
            decoys: [`كذبة أ ${n}`, `كذبة ب ${n}`, `كذبة ج ${n}`],
          };
        }),
      };
    })
    .respond('trivia-checker', (request) => {
      const { items } = request.input as { items: string[] };
      return {
        verdicts: items.map((text, index) => {
          const ok = !text.includes(MOCK_FLAG);
          return { index, ok, reason: ok ? '' : 'flagged by mock' };
        }),
      };
    })
    .respond('moderator', (request) => {
      const { items } = request.input as { items: string[] };
      return {
        verdicts: items.map((text, index) => {
          const ok = !text.includes(MOCK_FLAG);
          return { index, ok, reason: ok ? '' : 'flagged by mock' };
        }),
      };
    });
}
