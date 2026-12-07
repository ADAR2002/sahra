import { describe, expect, it } from 'vitest';
import { llmServiceFor } from '../../test/ai-fakes.js';
import { LlmError } from '../ai/llm.types.js';
import { createMockLlm, MOCK_FLAG } from '../ai/mock.provider.js';
import { ModerationService } from '../moderation/moderation.service.js';
import {
  ASK_COUNT,
  cleanPrompts,
  MIN_PACK_SIZE,
  PACK_SIZE,
  PackGenerator,
} from './pack-generator.js';

function setup() {
  const mock = createMockLlm();
  const { llm, usage } = llmServiceFor(mock);
  const generator = new PackGenerator(llm, new ModerationService(llm));
  return { mock, usage, generator };
}

const prompts = (n: number, extra: (i: number) => string = () => '') =>
  Array.from({ length: n }, (_, i) => `سؤال رقم ${i + 1}${extra(i)}: ___`);

describe('cleanPrompts', () => {
  it('settles blank spellings on "___" and tidies spaces', () => {
    expect(cleanPrompts(['الجار قبل _____', 'عصفور باليد  ولا…', 'أحسن عذر: ...'])).toEqual([
      'الجار قبل ___',
      'عصفور باليد ولا ___',
      'أحسن عذر: ___',
    ]);
  });

  it('drops prompts with no blank, two blanks, or too long', () => {
    expect(
      cleanPrompts(['ما في فراغ', '___ و ___', `${'كلام '.repeat(20)}___`, 'تمام ___']),
    ).toEqual(['تمام ___']);
  });

  it('drops repeats, including ones we already have, ignoring spelling noise', () => {
    expect(
      cleanPrompts(
        ['الجار قبل ___', 'الجار قَبل ___!', 'عصفور باليد ولا ___'],
        ['عصفور باليد ولا ___'],
      ),
    ).toEqual(['الجار قبل ___']);
  });
});

describe('PackGenerator', () => {
  it('writes, reviews and keeps a 20-prompt AI pack', async () => {
    const { mock, usage, generator } = setup();
    const pack = await generator.generate('kitchen');

    expect(pack).toMatchObject({ theme: 'kitchen', source: 'ai', title: 'تجريبي: المطبخ الشامي' });
    expect(pack.id).toMatch(/^ai-kitchen-/);
    expect(pack.prompts).toHaveLength(PACK_SIZE);
    expect(new Set(pack.prompts.map((p) => p.id)).size).toBe(PACK_SIZE);
    // One writer call, one reviewer call, both billed to the theme.
    expect(mock.calls.map((c) => c.promptKey)).toEqual(['pack-generator.v1', 'moderator.v1']);
    expect(usage.records.every((r) => r.scope === 'packs:kitchen')).toBe(true);
    // The reviewer saw the title (item 0) and every cleaned prompt.
    expect((mock.calls[1]!.input as { items: string[] }).items).toHaveLength(ASK_COUNT + 1);
  });

  it('tells the model which prompts the theme already has', async () => {
    const { mock, generator } = setup();
    const first = await generator.generate('school');
    await generator.generate('school', [first]);
    expect(mock.calls[2]!.user).toContain(first.prompts[0]!.text);
  });

  it('drops prompts the reviewer rejects, and keeps the pack if enough survive', async () => {
    const { mock, generator } = setup();
    // 6 of 26 flagged: 20 left.
    mock.enqueue('pack-generator', {
      data: { title: 'حلو', prompts: prompts(ASK_COUNT, (i) => (i < 6 ? MOCK_FLAG : '')) },
    });
    const pack = await generator.generate('family');
    expect(pack.prompts).toHaveLength(20);
    expect(pack.prompts.some((p) => p.text.includes(MOCK_FLAG))).toBe(false);
  });

  it('writes a second pack when too few survive, and gives up after that', async () => {
    const { mock, generator } = setup();
    const mostlyBad = {
      data: {
        title: 'حلو',
        prompts: prompts(ASK_COUNT, (i) => (i < ASK_COUNT - MIN_PACK_SIZE + 1 ? MOCK_FLAG : '')),
      },
    };
    mock.enqueue('pack-generator', mostlyBad, mostlyBad);
    const err = await generator.generate('work').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect(mock.calls.filter((c) => c.promptKey === 'pack-generator.v1')).toHaveLength(2);
  });

  it('fails closed: no review, no pack', async () => {
    const { mock, generator } = setup();
    mock.enqueue('moderator', { error: 'API' });
    await expect(generator.generate('mixed')).rejects.toBeInstanceOf(LlmError);
  });

  it('treats prompts the reviewer skipped as rejected', async () => {
    const { mock, generator } = setup();
    // The reviewer only answers for the title and 10 prompts.
    mock.enqueue('moderator', {
      data: {
        verdicts: Array.from({ length: 11 }, (_, index) => ({ index, ok: true, reason: '' })),
      },
    });
    mock.enqueue('moderator', {
      data: {
        verdicts: Array.from({ length: 11 }, (_, index) => ({ index, ok: true, reason: '' })),
      },
    });
    await expect(generator.generate('mixed')).rejects.toThrow(/passed review/);
  });

  it('replaces a rejected title with the theme name', async () => {
    const { mock, generator } = setup();
    mock.enqueue('pack-generator', { data: { title: `عنوان ${MOCK_FLAG}`, prompts: prompts(20) } });
    const pack = await generator.generate('kitchen');
    expect(pack.title).toBe('المطبخ الشامي');
  });

  it('catches profanity even if the reviewer misses it', async () => {
    const { mock, generator } = setup();
    mock.enqueue('pack-generator', {
      data: { title: 'حلو', prompts: [...prompts(20), 'شو قال الشرموط ___'] },
    });
    const pack = await generator.generate('kitchen');
    expect(pack.prompts.some((p) => p.text.includes('شرموط'))).toBe(false);
  });
});
