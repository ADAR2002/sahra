import { MAX_PLAYERS, THEME_IDS } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { BLANK } from '../game/content.js';
import { BUILTIN_PACKS, builtinPackFor, SYRIAN_STARTER_PACK } from './prompts.ar.js';

describe('built-in prompt packs', () => {
  const packs = Object.values(BUILTIN_PACKS);

  it('one per theme, each with enough prompts for a full 8-player game', () => {
    expect(Object.keys(BUILTIN_PACKS).sort()).toEqual([...THEME_IDS].sort());
    for (const pack of packs) {
      expect(pack.prompts.length, pack.id).toBeGreaterThanOrEqual(2 * MAX_PLAYERS + 1);
      expect(pack.source).toBe('static');
    }
    // The original pack lives on as «منوّع», with its old ids.
    expect(BUILTIN_PACKS.mixed).toBe(SYRIAN_STARTER_PACK);
    expect(SYRIAN_STARTER_PACK.prompts[0]!.id).toBe('s01');
  });

  it('every prompt has exactly one blank; ids and texts are unique across all packs', () => {
    const all = packs.flatMap((p) => p.prompts);
    for (const p of all) expect(p.text.split(BLANK), p.text).toHaveLength(2);
    expect(new Set(packs.map((p) => p.id)).size).toBe(packs.length);
    expect(new Set(all.map((p) => p.text)).size).toBe(all.length);
    for (const pack of packs) {
      expect(new Set(pack.prompts.map((p) => p.id)).size).toBe(pack.prompts.length);
    }
  });

  it('a picked theme gets its own pack; random prefers a pack the room has not played', () => {
    expect(builtinPackFor('kitchen', [], () => 0)).toBe(BUILTIN_PACKS.kitchen);
    const playedAllButWork = packs.filter((p) => p.theme !== 'work').map((p) => p.id);
    expect(builtinPackFor('random', playedAllButWork, () => 0)).toBe(BUILTIN_PACKS.work);
    // Everything played: any pack will do.
    const all = packs.map((p) => p.id);
    expect(packs).toContain(builtinPackFor('random', all, (n) => n - 1));
  });
});
