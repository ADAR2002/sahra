import type { GameView } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { roundEmoji, roundHint, roundTitle } from './game-utils';

const game = (patch: Partial<GameView>): GameView => ({
  pack: { title: 'T', source: 'static' },
  groupFacts: false,
  categoryPicks: null,
  round: 1,
  roundCount: 3,
  roundKind: 'LIAR',
  multiplier: 1,
  answeredPlayerIds: [],
  matchup: null,
  matchupIndex: 0,
  matchupCount: 3,
  roundPoints: null,
  ...patch,
});

describe('round titles', () => {
  it('«مين الكذّاب؟» mode numbers its rounds and makes the last one special', () => {
    expect(roundTitle(game({ round: 1 }), 'LIAR')).toBe('الجولة 1 من 3');
    expect(roundTitle(game({ round: 2, multiplier: 2 }), 'LIAR')).toBe('الجولة 2 من 3');
    expect(roundHint(game({ round: 2, multiplier: 2 }), 'LIAR')).toContain('×2');
    const last = game({ round: 3, multiplier: 3 });
    expect(roundTitle(last, 'LIAR')).toBe('السؤال الأخير!');
    expect(roundHint(last, 'LIAR')).toContain('×3');
    expect(roundEmoji(last, 'LIAR')).toBe('🔥');
  });

  it('the party game keeps naming its rounds by kind', () => {
    expect(roundTitle(game({ round: 1, roundKind: 'PAIRS' }), 'PARTY')).toBe('الجولة 1 من 3');
    expect(roundTitle(game({ round: 2, multiplier: 2 }), 'PARTY')).toBe('مين الكذّاب؟');
    expect(roundTitle(game({ round: 3, roundKind: 'FINAL' }), 'PARTY')).toBe('الجولة الأخيرة!');
  });

  it('«عن الشلّة» says the questions are about the players', () => {
    expect(roundHint(game({ round: 1, groupFacts: true }), 'LIAR')).toMatch(/عن واحد منكن/);
    expect(roundHint(game({ round: 1 }), 'LIAR')).toMatch(/معلومة غريبة/);
  });
});
