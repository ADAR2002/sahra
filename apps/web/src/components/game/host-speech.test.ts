import type { GameView, MatchupView, RoomView } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { speechAction } from './host-speech';

const player = (id: string) => ({
  id,
  nickname: `name-${id}`,
  character: 0,
  connected: true,
  isVip: false,
  score: 0,
});

const matchup = (prompt: string, aboutPlayerId: string | null = null) =>
  ({ prompt, aboutPlayerId, category: null, answers: [], result: null }) as unknown as MatchupView;

const game = (patch: Partial<GameView> = {}): GameView =>
  ({
    round: 1,
    roundCount: 3,
    roundKind: 'PAIRS',
    multiplier: 1,
    answeredPlayerIds: [],
    matchup: null,
    matchupIndex: 0,
    matchupCount: 2,
    ...patch,
  }) as GameView;

const room = (patch: Partial<RoomView>): RoomView => ({
  code: 'BCDF',
  phase: 'LOBBY',
  players: [player('a'), player('b')],
  hostConnected: true,
  screen: 'TV',
  version: 1,
  theme: 'random',
  serverNow: 0,
  deadline: null,
  mode: 'PARTY',
  liarSource: 'BUILTIN',
  game: null,
  mafia: null,
  ...patch,
});

describe('speechAction', () => {
  const first = game({ matchup: matchup('أطيب أكلة ___'), matchupIndex: 0 });
  const second = game({ matchup: matchup('أسوأ هدية'), matchupIndex: 1 });

  it('reads the question when its vote opens, once', () => {
    expect(
      speechAction(
        room({ phase: 'ANSWERING', game: game() }),
        room({ phase: 'VOTING', game: first }),
      ),
    ).toEqual({ say: ['أطيب أكلة ___'] });
    expect(
      speechAction(room({ phase: 'VOTING', game: first }), room({ phase: 'VOTING', game: first })),
    ).toBeNull();
  });

  it('reads the next question after a reveal', () => {
    expect(
      speechAction(
        room({ phase: 'MATCHUP_REVEAL', game: first }),
        room({ phase: 'VOTING', game: second }),
      ),
    ).toEqual({ say: ['أسوأ هدية'] });
  });

  it('«عن الشلّة»: says whose fact it is first', () => {
    const about = game({ matchup: matchup('بيحب الملوخية', 'b') });
    expect(
      speechAction(
        room({ phase: 'ANSWERING', game: game() }),
        room({ phase: 'VOTING', game: about }),
      ),
    ).toEqual({ say: ['معلومة عن name-b', 'بيحب الملوخية'] });
  });

  it('stops talking when the vote ends', () => {
    expect(
      speechAction(
        room({ phase: 'VOTING', game: first }),
        room({ phase: 'MATCHUP_REVEAL', game: first }),
      ),
    ).toBe('stop');
  });

  it('stays quiet on the first snapshot, another room, or anything else', () => {
    expect(speechAction(null, room({ phase: 'VOTING', game: first }))).toBeNull();
    expect(speechAction(room({}), room({ code: 'ZZZZ', phase: 'VOTING', game: first }))).toBeNull();
    expect(speechAction(room({}), room({ phase: 'ROUND_INTRO', game: game() }))).toBeNull();
  });
});
