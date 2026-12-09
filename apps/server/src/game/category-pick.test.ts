import { type GameMode, TRIVIA_CATEGORY_IDS, type TriviaCategory } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { TEST_PACK } from '../../test/game-fixtures.js';
import type { TriviaPack } from './content.js';
import { createRoom, reduce, type ReduceResult } from './room.reducer.js';
import type { RoomEvent, RoomState } from './room.state.js';
import { toRoomView } from './room.view.js';
import { DEFAULT_TIMINGS as T } from './timings.js';

// «مين الكذّاب؟»: before each round's questions, players pick what they're about.

const HOST = { role: 'host' } as const;

/** 4 questions in each of the 5 categories: "<CATEGORY> i ___". */
const CATEGORIZED: TriviaPack = {
  id: 'cat-trivia',
  title: 'Categorized',
  source: 'static',
  questions: TRIVIA_CATEGORY_IDS.flatMap((category) =>
    Array.from({ length: 4 }, (_, i) => ({
      id: `${category}-${i}`,
      question: `${category} ${i} ___`,
      answer: `truth ${category} ${i}`,
      alternates: [],
      decoys: [`decoy ${category} ${i}`],
      category,
    })),
  ),
};

interface World {
  state: RoomState;
  now: number;
}

function ok(result: ReduceResult) {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result;
}

function send(w: World, event: RoomEvent): void {
  w.state = ok(reduce(w.state, event, { now: w.now })).state;
}

function attempt(w: World, event: RoomEvent): string | null {
  const r = reduce(w.state, event, { now: w.now });
  if (!r.ok) return r.error.code;
  w.state = r.state;
  return null;
}

function tick(w: World): void {
  const deadline = w.state.deadline;
  if (deadline === null) throw new Error(`no deadline in ${w.state.phase}`);
  w.now = deadline;
  send(w, { type: 'DEADLINE_REACHED', deadline });
}

function started(ids: string[], mode: GameMode = 'LIAR', trivia = CATEGORIZED): World {
  const w: World = {
    state: createRoom({ code: 'BCDF', hostTokenHash: 'h', hostSocketId: 'host' }, { now: 1_000 }),
    now: 1_000,
  };
  for (const id of ids) {
    send(w, {
      type: 'PLAYER_JOINED',
      playerId: id,
      nickname: id,
      tokenHash: id,
      socketId: `s-${id}`,
    });
  }
  send(w, { type: 'MODE_SELECTED', actor: HOST, mode });
  send(w, { type: 'GAME_STARTED', actor: HOST, seed: 7, pack: TEST_PACK, trivia });
  return w;
}

const picks = (w: World) => w.state.game!.categoryPicks;
const pick = (playerId: string, category: TriviaCategory) =>
  ({ type: 'CATEGORY_PICKED', playerId, category }) as const;

/** Plays a round from CATEGORY_PICK through its results (everyone takes their first option). */
function playRound(w: World): void {
  for (const p of picks(w)) {
    if (w.state.phase === 'CATEGORY_PICK') send(w, pick(p.pickerId, p.options[0]!));
  }
  while (w.state.phase !== 'ROUND_RESULTS') tick(w);
}

describe('picking categories', () => {
  it('after the round intro, one player per question picks from three categories', () => {
    const w = started(['a', 'b', 'c']);
    expect(w.state.phase).toBe('ROUND_INTRO');
    expect(w.state.game!.prompts).toEqual([]); // drawn only once the picks are in
    tick(w);
    expect(w.state.phase).toBe('CATEGORY_PICK');
    expect(w.state.deadline).toBe(w.now + T.categoryPickMs);

    const view = toRoomView(w.state, w.now).game!.categoryPicks!;
    expect(view.map((p) => p.pickerId)).toEqual(['a', 'b', 'c']);
    for (const p of view) {
      expect(p.options).toHaveLength(3);
      expect(new Set(p.options).size).toBe(3);
      expect(p.choice).toBeNull();
    }
  });

  it('only the picker may pick, only from what they were offered, and only once', () => {
    const w = started(['a', 'b', 'c']);
    tick(w);
    const [first] = picks(w);
    const notOffered = TRIVIA_CATEGORY_IDS.find((c) => !first!.options.includes(c))!;
    expect(attempt(w, pick('zz', first!.options[0]!))).toBe('NOT_ALLOWED');
    expect(attempt(w, pick('a', notOffered))).toBe('NOT_ALLOWED');
    expect(attempt(w, pick('a', first!.options[1]!))).toBe(null);
    expect(attempt(w, pick('a', first!.options[0]!))).toBe('ALREADY_SUBMITTED');
    expect(toRoomView(w.state, w.now).game!.categoryPicks![0]!.choice).toBe(first!.options[1]);
  });

  it('once everyone has picked: each question comes from its category, shown on screen', () => {
    const w = started(['a', 'b', 'c']);
    tick(w);
    const chosen = picks(w).map((p) => p.options[2]!);
    picks(w).forEach((p, i) => send(w, pick(p.pickerId, chosen[i]!)));
    expect(w.state.phase).toBe('ANSWERING');
    const prompts = w.state.game!.prompts;
    expect(prompts.map((p) => p.category)).toEqual(chosen);
    expect(prompts.map((p) => p.text.split(' ')[0])).toEqual(chosen);
    expect(toRoomView(w.state, w.now).game!.categoryPicks).toBeNull();

    while (w.state.phase !== 'VOTING') {
      for (const p of prompts) {
        for (const id of p.authorIds) {
          send(w, {
            type: 'ANSWER_SUBMITTED',
            playerId: id,
            promptId: p.id,
            text: `${id} ${p.id}`,
          });
        }
      }
    }
    expect(toRoomView(w.state, w.now).game!.matchup!.category).toBe(chosen[0]);
  });

  it('time out: whoever didn’t pick gets one of their options at random', () => {
    const w = started(['a', 'b', 'c']);
    tick(w);
    const offered = picks(w).map((p) => p.options);
    send(w, pick('a', offered[0]![0]!));
    tick(w);
    expect(w.state.phase).toBe('ANSWERING');
    const categories = w.state.game!.prompts.map((p) => p.category!);
    expect(categories[0]).toBe(offered[0]![0]);
    categories.forEach((c, i) => expect(offered[i]).toContain(c));
  });

  it('takes turns round the room over the game, never twice in a round', () => {
    const w = started(['a', 'b', 'c', 'd']);
    const pickers: string[][] = [];
    for (let round = 1; round <= 3; round++) {
      tick(w); // intro → picking
      pickers.push(picks(w).map((p) => p.pickerId));
      playRound(w);
      tick(w); // results → next round (or game over)
    }
    expect(pickers).toEqual([['a', 'b', 'c'], ['d', 'a', 'b'], ['c']]);
    expect(w.state.phase).toBe('GAME_OVER');
  });

  it('skips a player who is offline, and the last picker going offline ends the picking', () => {
    const w = started(['a', 'b', 'c', 'd']);
    send(w, { type: 'SOCKET_DISCONNECTED', socketId: 's-b' });
    tick(w);
    expect(picks(w).map((p) => p.pickerId)).toEqual(['a', 'c', 'd']);
    send(w, pick('a', picks(w)[0]!.options[0]!));
    send(w, pick('c', picks(w)[1]!.options[0]!));
    send(w, { type: 'SOCKET_DISCONNECTED', socketId: 's-d' });
    expect(w.state.phase).toBe('ANSWERING');
  });

  it('no repeats within a game, even when everyone keeps picking the same category', () => {
    const w = started(['a', 'b', 'c']);
    const asked: string[] = [];
    for (let round = 1; round <= 3; round++) {
      tick(w);
      for (const p of picks(w)) {
        const favourite = p.options.includes('BODY') ? 'BODY' : p.options[0]!;
        send(w, pick(p.pickerId, favourite));
      }
      asked.push(...w.state.game!.prompts.map((p) => p.text));
      playRound(w);
      tick(w);
    }
    expect(asked).toHaveLength(7);
    expect(new Set(asked).size).toBe(7);
  });

  it('only offers categories that still have questions, and skips picking with fewer than two', () => {
    const oneCategory: TriviaPack = {
      ...CATEGORIZED,
      questions: CATEGORIZED.questions.filter((q) => q.category === 'FOOD'),
    };
    const w = started(['a', 'b', 'c'], 'LIAR', oneCategory);
    tick(w);
    expect(w.state.phase).toBe('ANSWERING');
    expect(w.state.game!.prompts.every((p) => p.category === 'FOOD')).toBe(true);
  });

  it('nobody picks in the party game or with questions that have no category', () => {
    const party = started(['a', 'b', 'c'], 'PARTY');
    expect(party.state.game!.categoryPicks).toEqual([]);
    const uncategorized: TriviaPack = {
      ...CATEGORIZED,
      questions: CATEGORIZED.questions.map(({ category: _, ...q }) => q),
    };
    const w = started(['a', 'b', 'c'], 'LIAR', uncategorized);
    tick(w);
    expect(w.state.phase).toBe('ANSWERING');
  });
});
