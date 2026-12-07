import { describe, expect, it } from 'vitest';
import { BLANK } from '../game/content.js';
import { sameAnswer } from '../game/normalize.js';
import { LIAR_QUESTIONS } from '../game/rules.js';
import { SYRIAN_TRIVIA_PACK } from './trivia.ar.js';

describe('Syrian trivia pack', () => {
  const { questions } = SYRIAN_TRIVIA_PACK;

  it('has plenty of questions for many games', () => {
    expect(questions.length).toBeGreaterThanOrEqual(10 * LIAR_QUESTIONS);
  });

  it('every question has exactly one blank, a unique id and unique text', () => {
    for (const q of questions) expect(q.question.split(BLANK)).toHaveLength(2);
    expect(new Set(questions.map((q) => q.id)).size).toBe(questions.length);
    expect(new Set(questions.map((q) => q.question)).size).toBe(questions.length);
  });

  it('has 3 different fakes per question, none of them a spelling of the truth', () => {
    for (const q of questions) {
      expect(q.decoys).toHaveLength(3);
      const truths = [q.answer, ...q.alternates];
      for (const decoy of q.decoys) {
        expect(
          truths.some((t) => sameAnswer(t, decoy)),
          `${q.id}: ${decoy}`,
        ).toBe(false);
      }
      expect(new Set(q.decoys).size).toBe(3);
    }
  });
});
