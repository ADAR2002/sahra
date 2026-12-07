import { describe, expect, it } from 'vitest';
import { llmServiceFor } from '../../test/ai-fakes.js';
import { LlmError } from '../ai/llm.types.js';
import { createMockLlm, MOCK_FLAG } from '../ai/mock.provider.js';
import {
  cleanTrivia,
  TRIVIA_ASK_COUNT,
  TRIVIA_PACK_SIZE,
  TriviaGenerator,
} from './trivia-generator.js';

function setup() {
  const mock = createMockLlm();
  const { llm, usage } = llmServiceFor(mock);
  return { mock, usage, generator: new TriviaGenerator(llm) };
}

const q = (n: number, patch: Partial<Parameters<typeof cleanTrivia>[0][number]> = {}) => ({
  question: `سؤال ${n}: ___`,
  answer: `جواب ${n}`,
  alternates: [],
  decoys: [`كذبة أ ${n}`, `كذبة ب ${n}`, `كذبة ج ${n}`],
  ...patch,
});

describe('cleanTrivia', () => {
  it('keeps good questions and settles the blank', () => {
    expect(cleanTrivia([q(1, { question: 'الأخطبوط عندو.... قلوب' })])).toEqual([
      {
        question: 'الأخطبوط عندو ___ قلوب',
        answer: 'جواب 1',
        alternates: [],
        decoys: ['كذبة أ 1', 'كذبة ب 1', 'كذبة ج 1'],
      },
    ]);
  });

  it('drops fakes that are really the truth, and repeated fakes', () => {
    const [clean] = cleanTrivia([
      q(1, { answer: '3', alternates: ['تلاتة'], decoys: ['٣', 'تلاته', '5', '٥', '8'] }),
    ]);
    expect(clean!.decoys).toEqual(['5', '8']);
  });

  it('drops a question left with fewer than 2 fakes', () => {
    expect(cleanTrivia([q(1, { answer: '3', decoys: ['3', '٣', '5'] })])).toEqual([]);
  });

  it('drops no-blank, two-blank, long answers, profanity and known questions', () => {
    const out = cleanTrivia(
      [
        q(1, { question: 'ما في فراغ' }),
        q(2, { question: '___ و ___' }),
        q(3, { answer: 'جواب طويل كتير كتير كتير كتير كتير' }),
        q(4, { decoys: ['شرموط', 'كذبة', 'كذبة تانية'] }),
        q(5),
        q(6),
      ],
      ['سؤال 6: ___'],
    );
    expect(out.map((x) => x.question)).toEqual(['سؤال 5: ___']);
  });
});

describe('TriviaGenerator', () => {
  it('writes, fact-checks and keeps a 10-question pack', async () => {
    const { mock, usage, generator } = setup();
    const pack = await generator.generate();
    expect(pack).toMatchObject({ source: 'ai', title: 'تجريبي: مين الكذّاب' });
    expect(pack.id).toMatch(/^ai-trivia-/);
    expect(pack.questions).toHaveLength(TRIVIA_PACK_SIZE);
    expect(mock.calls.map((c) => c.promptKey)).toEqual(['trivia-writer.v1', 'trivia-checker.v1']);
    // The checker saw the title plus every cleaned question, with answer and fakes.
    const items = (mock.calls[1]!.input as { items: string[] }).items;
    expect(items).toHaveLength(TRIVIA_ASK_COUNT + 1);
    expect(items[1]).toMatch(/answer: .* \| fakes: /);
    expect(usage.records.every((r) => r.scope === 'trivia')).toBe(true);
  });

  it('drops questions the checker rejects', async () => {
    const { mock, generator } = setup();
    mock.enqueue('trivia-writer', {
      data: {
        title: 'حلو',
        questions: Array.from({ length: 12 }, (_, i) =>
          q(i, i < 3 ? { answer: `${MOCK_FLAG} ${i}` } : {}),
        ),
      },
    });
    const pack = await generator.generate();
    expect(pack.questions).toHaveLength(9);
    expect(pack.questions.some((x) => x.answer.includes(MOCK_FLAG))).toBe(false);
  });

  it('fails closed when the checker cannot run', async () => {
    const { mock, generator } = setup();
    mock.enqueue('trivia-checker', { error: 'API' });
    await expect(generator.generate()).rejects.toBeInstanceOf(LlmError);
  });

  it('writes a second set when too few pass, then gives up', async () => {
    const { mock, generator } = setup();
    const mostlyBad = {
      data: {
        title: 'حلو',
        questions: Array.from({ length: 10 }, (_, i) =>
          q(i, i < 5 ? { answer: `${MOCK_FLAG} ${i}` } : {}),
        ),
      },
    };
    mock.enqueue('trivia-writer', mostlyBad, mostlyBad);
    await expect(generator.generate()).rejects.toThrow(/passed the check/);
    expect(mock.calls.filter((c) => c.promptKey === 'trivia-writer.v1')).toHaveLength(2);
  });
});
