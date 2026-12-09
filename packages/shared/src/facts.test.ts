import { describe, expect, it } from 'vitest';
import { blankFact, FACT_MAX_LENGTH, factSubmitPayloadSchema, liarSourceSchema } from './facts.js';

describe('blankFact', () => {
  it('hides the first copy of the hidden part', () => {
    expect(blankFact('أكلت 12 صحن فول بقعدة وحدة', '12')).toEqual({
      ok: true,
      question: 'أكلت ___ صحن فول بقعدة وحدة',
    });
    expect(blankFact('عندي 2 قطط و 2 كلاب', '2')).toEqual({
      ok: true,
      question: 'عندي ___ قطط و 2 كلاب',
    });
  });

  it('rejects a hidden part that is not in the sentence', () => {
    expect(blankFact('بخاف من البسينات', 'الكلاب')).toEqual({ ok: false, reason: 'NOT_FOUND' });
    expect(blankFact('بخاف من البسينات', '')).toEqual({ ok: false, reason: 'NOT_FOUND' });
  });

  it('rejects hiding everything, and a sentence that already has a blank', () => {
    expect(blankFact('بنام بالنهار.', 'بنام بالنهار')).toEqual({ ok: false, reason: 'WHOLE' });
    expect(blankFact('أنا ___ كتير', 'كتير')).toEqual({ ok: false, reason: 'HAS_BLANK' });
  });
});

describe('fact payload', () => {
  it('trims all three parts and limits the sentence', () => {
    const parsed = factSubmitPayloadSchema.parse({
      text: '  بعرف  إحكي  5 لغات ',
      hidden: ' 5 ',
      fake: ' 3 ',
    });
    expect(parsed).toEqual({ text: 'بعرف إحكي 5 لغات', hidden: '5', fake: '3' });
    const long = 'ا'.repeat(FACT_MAX_LENGTH + 1);
    expect(factSubmitPayloadSchema.safeParse({ text: long, hidden: 'ا', fake: 'ب' }).success).toBe(
      false,
    );
  });

  it('has two question sources', () => {
    expect(liarSourceSchema.options).toEqual(['BUILTIN', 'GROUP']);
  });
});
