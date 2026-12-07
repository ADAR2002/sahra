import { describe, expect, it } from 'vitest';
import { AnthropicProvider } from '../../src/ai/anthropic.provider.js';
import { costUsd } from '../../src/ai/pricing.js';
import { TRIVIA_PACK_SIZE, TriviaGenerator } from '../../src/content/trivia-generator.js';
import { llmServiceFor } from '../ai-fakes.js';

/**
 * One real "مين الكذّاب" pack from Claude (writer + fact-checker). Costs money.
 * Run on purpose only: `pnpm --filter @sahra/server test:live`.
 * Read the printed facts: the checker lowers the risk of a wrong one, it can't remove it.
 */
describe('live: Claude writes trivia', () => {
  it('returns a checked pack with one blank and real fakes per question', async () => {
    const provider = new AnthropicProvider({
      model: process.env.LLM_MODEL ?? 'claude-opus-5-5',
      effort: 'low',
    });
    const { llm, usage } = llmServiceFor(provider);
    const pack = await new TriviaGenerator(llm).generate();

    console.log(
      `\n${pack.title}\n${pack.questions
        .map((q) => `  ${q.question.replace('___', `[${q.answer}]`)}  ✗ ${q.decoys.join(' / ')}`)
        .join('\n')}`,
    );
    const total = usage.records.reduce((sum, r) => sum + (costUsd(r.model, r.usage) ?? 0), 0);
    console.log(`calls: ${usage.records.length}, cost: $${total.toFixed(4)}`);

    expect(pack.questions).toHaveLength(TRIVIA_PACK_SIZE);
    for (const q of pack.questions) {
      expect(q.question.split('___')).toHaveLength(2);
      expect(q.decoys.length).toBeGreaterThanOrEqual(2);
    }
  });
});
