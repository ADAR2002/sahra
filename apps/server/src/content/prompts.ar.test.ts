import { MAX_PLAYERS } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { BLANK } from '../game/content.js';
import { SYRIAN_STARTER_PACK } from './prompts.ar.js';

describe('Syrian starter pack', () => {
  const { prompts } = SYRIAN_STARTER_PACK;

  it('has enough prompts for a full game with no repeats (2 pair rounds + final)', () => {
    expect(prompts.length).toBeGreaterThanOrEqual(2 * MAX_PLAYERS + 1);
  });

  it('every prompt has exactly one blank, a unique id and unique text', () => {
    for (const p of prompts) expect(p.text.split(BLANK)).toHaveLength(2);
    expect(new Set(prompts.map((p) => p.id)).size).toBe(prompts.length);
    expect(new Set(prompts.map((p) => p.text)).size).toBe(prompts.length);
  });
});
