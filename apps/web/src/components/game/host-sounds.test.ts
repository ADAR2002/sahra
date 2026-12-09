import type { GameView, RoomView } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { soundCues } from './host-sounds';

const player = (id: string) => ({
  id,
  nickname: id,
  character: 0,
  connected: true,
  isVip: false,
  score: 0,
});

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

const cues = (prev: Partial<RoomView>, next: Partial<RoomView>) =>
  soundCues(room(prev), room(next)).map((c) => c.cue);

describe('soundCues', () => {
  it('pops when a player joins the lobby, and only then', () => {
    expect(cues({}, { players: [player('a'), player('b'), player('c')] })).toEqual(['join']);
    expect(cues({}, {})).toEqual([]);
  });

  it('plays nothing for the first snapshot or another room', () => {
    expect(soundCues(null, room({ phase: 'GAME_OVER' }))).toEqual([]);
    expect(soundCues(room({}), room({ code: 'ZZZZ', phase: 'GAME_OVER' }))).toEqual([]);
  });

  it('jingles at each round intro and fanfares at game over, once', () => {
    const g = game();
    expect(cues({ phase: 'LOBBY' }, { phase: 'ROUND_INTRO', game: g })).toEqual(['start']);
    expect(cues({ phase: 'ROUND_INTRO', game: g }, { phase: 'ROUND_INTRO', game: g })).toEqual([]);
    expect(cues({ phase: 'ROUND_RESULTS', game: g }, { phase: 'GAME_OVER', game: g })).toEqual([
      'win',
    ]);
  });

  it('whooshes at each reveal, not again when the same reveal re-renders', () => {
    const g = game();
    expect(cues({ phase: 'VOTING', game: g }, { phase: 'MATCHUP_REVEAL', game: g })).toEqual([
      'reveal',
    ]);
    expect(
      cues({ phase: 'MATCHUP_REVEAL', game: g }, { phase: 'MATCHUP_REVEAL', game: g }),
    ).toEqual([]);
  });

  it('Mafia: a jingle for the roles, then night falls, dawn breaks, the verdict lands', () => {
    expect(cues({ phase: 'LOBBY' }, { phase: 'MAFIA_ROLES' })).toEqual(['start']);
    expect(cues({ phase: 'MAFIA_ROLES' }, { phase: 'MAFIA_NIGHT' })).toEqual(['night']);
    expect(cues({ phase: 'MAFIA_NIGHT' }, { phase: 'MAFIA_NIGHT' })).toEqual([]);
    expect(cues({ phase: 'MAFIA_NIGHT' }, { phase: 'MAFIA_DAWN' })).toEqual(['dawn']);
    expect(cues({ phase: 'MAFIA_VOTE' }, { phase: 'MAFIA_VERDICT' })).toEqual(['reveal']);
  });

  it('LIAR: dings when the truth card uncovers (it comes last)', () => {
    const answers = ['x', 'y', 'z', 't'].map((id) => ({ id, text: id, reveal: null }));
    const g = game({
      roundKind: 'LIAR',
      matchup: { prompt: 'q', answers, result: null } as unknown as GameView['matchup'],
    });
    const result = soundCues(
      room({ phase: 'VOTING', game: g }),
      room({ phase: 'MATCHUP_REVEAL', game: g }),
    );
    expect(result.map((c) => c.cue)).toEqual(['reveal', 'truth']);
    expect(result[1]!.delayS).toBeCloseTo(3 * 1.2 + 0.3);
  });
});
