import { describe, expect, it } from 'vitest';
import { AnthropicProvider } from '../../src/ai/anthropic.provider.js';
import { costUsd } from '../../src/ai/pricing.js';
import { PackGenerator, PACK_SIZE } from '../../src/content/pack-generator.js';
import { ModerationService } from '../../src/moderation/moderation.service.js';
import { llmServiceFor } from '../ai-fakes.js';

/**
 * One real pack from Claude, end to end (writer + reviewer). Costs a few cents.
 * Run on purpose only: `pnpm --filter @sahra/server test:live`.
 * Credentials: `ant auth login`, or ANTHROPIC_API_KEY.
 */
describe('live: Claude writes a pack', () => {
  it('returns a reviewed Syrian pack with one blank per prompt', async () => {
    const provider = new AnthropicProvider({
      model: process.env.LLM_MODEL ?? 'claude-opus-5-5',
      effort: 'low',
    });
    const { llm, usage } = llmServiceFor(provider);
    const generator = new PackGenerator(llm, new ModerationService(llm));

    const pack = await generator.generate('kitchen');

    console.log(`\n${pack.title}\n${pack.prompts.map((p) => `  ${p.text}`).join('\n')}`);
    const total = usage.records.reduce((sum, r) => sum + (costUsd(r.model, r.usage) ?? 0), 0);
    console.log(`calls: ${usage.records.length}, cost: $${total.toFixed(4)}`);

    expect(pack.source).toBe('ai');
    expect(pack.prompts).toHaveLength(PACK_SIZE);
    for (const prompt of pack.prompts) expect(prompt.text.split('___')).toHaveLength(2);
  });
});
