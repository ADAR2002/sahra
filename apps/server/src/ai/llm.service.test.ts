import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { LlmError } from './llm.types.js';
import { MockLlmProvider } from './mock.provider.js';
import { llmServiceFor } from '../../test/ai-fakes.js';

const schema = z.object({ answer: z.string().min(1) });

function setup() {
  const mock = new MockLlmProvider().respond('pack-generator', () => ({ answer: 'default' }));
  const { llm, usage } = llmServiceFor(mock);
  const run = (timeoutMs = 1_000) =>
    llm.run({
      promptKey: 'pack-generator.v1',
      user: 'hi',
      input: {},
      outputSchema: schema,
      schema,
      scope: 'test',
      timeoutMs,
    });
  return { mock, llm, usage, run };
}

async function failure(promise: Promise<unknown>): Promise<LlmError> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(LlmError);
  return err as LlmError;
}

describe('LlmService', () => {
  it('returns validated data, sends the versioned system prompt, logs the cost', async () => {
    const { mock, usage, run } = setup();
    await expect(run()).resolves.toEqual({ answer: 'default' });
    expect(mock.calls[0]!.system).toContain('Sahra');
    expect(usage.records).toMatchObject([
      { ok: true, promptKey: 'pack-generator.v1', scope: 'test' },
    ]);
  });

  it('retries once when the reply breaks our rules', async () => {
    const { mock, usage, run } = setup();
    mock.enqueue('pack-generator', { data: { answer: '' } });
    await expect(run()).resolves.toEqual({ answer: 'default' });
    expect(mock.calls).toHaveLength(2);
    // The failed attempt still cost money, and is logged as such.
    expect(usage.records.map((r) => r.ok)).toEqual([false, true]);
  });

  it('gives up with INVALID after two bad replies', async () => {
    const { mock, run } = setup();
    mock.enqueue('pack-generator', { data: { nope: 1 } }, { data: 'not even an object' });
    expect((await failure(run())).kind).toBe('INVALID');
    expect(mock.calls).toHaveLength(2);
  });

  it('retries after a timeout', async () => {
    const { mock, run } = setup();
    mock.enqueue('pack-generator', { hang: true });
    await expect(run(50)).resolves.toEqual({ answer: 'default' });
    expect(mock.calls).toHaveLength(2);
  });

  it('does not retry a refusal: asking again would not change the answer', async () => {
    const { mock, run } = setup();
    mock.enqueue('pack-generator', { error: 'REFUSED' });
    expect((await failure(run())).kind).toBe('REFUSED');
    expect(mock.calls).toHaveLength(1);
  });

  it('does not retry API errors (the SDK already retried those)', async () => {
    const { mock, run } = setup();
    mock.enqueue('pack-generator', { error: 'API' });
    expect((await failure(run())).kind).toBe('API');
    expect(mock.calls).toHaveLength(1);
  });

  it('is disabled without a provider', async () => {
    const { llm } = llmServiceFor(null);
    expect(llm.enabled).toBe(false);
    const err = await failure(
      llm.run({
        promptKey: 'moderator.v1',
        user: '',
        input: {},
        outputSchema: schema,
        schema,
        scope: 'test',
      }),
    );
    expect(err.kind).toBe('API');
  });
});

describe('LlmService.stream', () => {
  function streamSetup() {
    const mock = new MockLlmProvider().respond('host', () => 'واحد اتنين تلاتة');
    const { llm, usage } = llmServiceFor(mock);
    const pieces: string[] = [];
    const stream = (over: { firstTextMs?: number; totalMs?: number; signal?: AbortSignal } = {}) =>
      llm.stream(
        {
          promptKey: 'host.v1',
          user: 'hi',
          input: {},
          scope: 'host:TEST',
          maxTokens: 100,
          firstTextMs: over.firstTextMs ?? 1_000,
          totalMs: over.totalMs ?? 2_000,
          signal: over.signal,
        },
        (delta) => pieces.push(delta),
      );
    return { mock, usage, pieces, stream };
  }

  it('passes text on piece by piece and logs the call', async () => {
    const { pieces, usage, stream } = streamSetup();
    const result = await stream();
    expect(result.text).toBe('واحد اتنين تلاتة');
    expect(pieces).toEqual(['واحد ', 'اتنين ', 'تلاتة']);
    expect(usage.records).toMatchObject([{ ok: true, promptKey: 'host.v1', scope: 'host:TEST' }]);
  });

  it('gives up with TIMEOUT when no text comes in time, and aborts the model', async () => {
    const { mock, usage, stream } = streamSetup();
    mock.enqueue('host', { hang: true });
    expect((await failure(stream({ firstTextMs: 30 }))).kind).toBe('TIMEOUT');
    expect(mock.streamCalls[0]!.signal.aborted).toBe(true);
    expect(usage.records).toMatchObject([{ ok: false }]);
  });

  it('gives up with TIMEOUT when the whole reply takes too long', async () => {
    const { mock, pieces, stream } = streamSetup();
    mock.enqueue('host', { data: 'كلمة '.repeat(50), chunkDelayMs: 20 });
    const err = await failure(stream({ firstTextMs: 500, totalMs: 120 }));
    expect(err.kind).toBe('TIMEOUT');
    expect(err.message).toMatch(/not finished/);
    expect(pieces.length).toBeGreaterThan(0);
    expect(pieces.length).toBeLessThan(50);
  });

  it('ends with CANCELLED when the caller stops it, and passes on nothing after', async () => {
    const { mock, pieces, stream } = streamSetup();
    mock.enqueue('host', { data: 'كلمة '.repeat(50), chunkDelayMs: 5 });
    const stop = new AbortController();
    const pending = stream({ signal: stop.signal });
    await new Promise((r) => setTimeout(r, 30));
    stop.abort();
    const seen = pieces.length;
    expect((await failure(pending)).kind).toBe('CANCELLED');
    expect(pieces.length).toBe(seen);
  });

  it('never retries (the moment would be over)', async () => {
    const { mock, stream } = streamSetup();
    mock.enqueue('host', { error: 'INVALID' });
    expect((await failure(stream())).kind).toBe('INVALID');
    expect(mock.streamCalls).toHaveLength(1);
  });
});
