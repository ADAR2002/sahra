import type { MafiaFacts, PartyFacts } from '../game/commentary.js';
import {
  LlmError,
  type LlmErrorKind,
  type LlmProvider,
  type LlmRequest,
  type LlmResponse,
  type LlmStreamRequest,
  type LlmStreamResult,
} from './llm.types.js';

const USAGE = { inputTokens: 1000, outputTokens: 500, cacheWriteTokens: 0, cacheReadTokens: 0 };

/** One scripted reply. Tests queue these to rehearse failures. */
export type MockStep =
  /** For stream(): `data` is the text, sent a word at a time, `chunkDelayMs` apart. */
  | { data: unknown; delayMs?: number; chunkDelayMs?: number }
  | { error: LlmErrorKind; delayMs?: number }
  /** Never answers: only the caller's timeout ends it. */
  | { hang: true };

type Responder = (request: Pick<LlmRequest, 'input' | 'user' | 'promptKey'>) => unknown;

export interface MockOptions {
  /** Pause between streamed words. Tests keep it tiny; dev uses a readable pace. */
  chunkDelayMs?: number;
}

/**
 * A fake model: deterministic, free, instant. Each prompt has a default
 * responder that returns plausible data; tests can queue scripted steps
 * (bad JSON, timeouts, refusals) that are used first, in order.
 */
export class MockLlmProvider implements LlmProvider {
  readonly name = 'mock';
  readonly calls: LlmRequest[] = [];
  readonly streamCalls: LlmStreamRequest[] = [];
  private readonly queues = new Map<string, MockStep[]>();
  private readonly responders = new Map<string, Responder>();

  constructor(private readonly options: MockOptions = {}) {}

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

  async stream(
    request: LlmStreamRequest,
    onText: (delta: string) => void,
  ): Promise<LlmStreamResult> {
    this.streamCalls.push(request);
    const name = request.promptKey.replace(/\.v\d+$/, '');
    const step = this.queues.get(name)?.shift();
    const { signal } = request;

    if (step && 'hang' in step) {
      await sleepUnless(24 * 60 * 60 * 1000, signal); // only an abort ends it
      throw new LlmError('TIMEOUT', 'mock hung');
    }
    await sleepUnless(step?.delayMs ?? 1, signal);
    if (step && 'error' in step) {
      throw new LlmError(step.error, `mock ${step.error}`, USAGE, 'mock');
    }

    let text: string;
    if (step && 'data' in step) {
      text = String(step.data);
    } else {
      const responder = this.responders.get(name);
      if (!responder) throw new LlmError('API', `mock has no responder for ${name}`);
      text = String(responder(request));
    }
    const chunkDelayMs =
      (step && 'chunkDelayMs' in step ? step.chunkDelayMs : undefined) ??
      this.options.chunkDelayMs ??
      1;
    // A word and the space after it, like the small pieces a real model sends.
    for (const piece of text.match(/\S+\s*/g) ?? []) {
      await sleepUnless(chunkDelayMs, signal);
      onText(piece);
    }
    return { text, model: 'mock', usage: USAGE, stop: 'end' };
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Like sleep, but an abort ends it at once with CANCELLED, as a real stream would. */
function sleepUnless(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cancelled = () => new LlmError('CANCELLED', 'mock stream aborted', USAGE, 'mock');
    if (signal.aborted) return reject(cancelled());
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(cancelled());
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Text containing this marker is rejected by the mock moderator. */
export const MOCK_FLAG = '[[flag]]';

/**
 * A mock with sensible defaults for our two prompts, so the whole pipeline
 * runs offline (LLM_PROVIDER=mock). Its prompts are labelled "تجريبي" so
 * nobody mistakes them for real content.
 */
export function createMockLlm(options: MockOptions = {}): MockLlmProvider {
  // Numbered across calls, so every pack is new (the generator drops repeats).
  let next = 1;
  return new MockLlmProvider(options)
    .respond('host', (request) => {
      const { facts } = request.input as { facts: PartyFacts };
      const leaders = facts.standings.filter((s) => s.rank === 1).map((s) => s.name);
      return facts.moment === 'GAME_OVER'
        ? `تجريبي: خلصت السهرة، ومبروك يا ${leaders.join(' و')}! 👑`
        : `تجريبي: بعد الجولة ${facts.round}، ${leaders.join(' و')} بالصدارة! 🚀 مين رح يلحق؟`;
    })
    .respond('mafia-narrator', (request) => {
      const { facts } = request.input as { facts: MafiaFacts };
      if (facts.moment === 'MAFIA_OVER') {
        return `تجريبي: خلصت اللعبة، وربحت ${facts.winner === 'MAFIA' ? 'المافيا' : 'الحارة'}!`;
      }
      const what = facts.out ? `${facts.out.name} طلع من اللعبة` : 'ما حدا طلع';
      return `تجريبي: ${facts.moment === 'MAFIA_DAWN' ? 'الصبح' : 'الحكم'} ${facts.round}، ${what} 🕵️`;
    })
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
