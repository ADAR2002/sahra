import { GROUP_FACTS_TITLE } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { startEvent, TEST_TRIVIA } from '../../test/game-fixtures.js';
import { createRoom, reduce, type ReduceResult } from './room.reducer.js';
import type { RoomEvent, RoomState } from './room.state.js';
import { toMeView, toRoomView } from './room.view.js';
import { groupRounds, LIAR_ROUNDS } from './rules.js';
import { DEFAULT_TIMINGS as T } from './timings.js';

// «مين الكذّاب؟ عن الشلّة»: the players write the questions, about themselves.

const HOST = { role: 'host' } as const;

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

/** A room of a, b, c playing «مين الكذّاب؟» «عن الشلّة», started. */
function writing(ids = ['a', 'b', 'c']): World {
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
  send(w, { type: 'MODE_SELECTED', actor: HOST, mode: 'LIAR' });
  send(w, { type: 'LIAR_SOURCE_SELECTED', actor: HOST, source: 'GROUP' });
  send(w, startEvent(HOST));
  return w;
}

const fact = (playerId: string, text = `${playerId} عندو 7 قطط`, hidden = '7', fake = '3') =>
  ({ type: 'FACT_SUBMITTED', playerId, text, hidden, fake }) as const;

/** Answers every prompt (everyone their own fake) and moves to the first vote. */
function answerAll(w: World): void {
  if (w.state.phase === 'ROUND_INTRO') tick(w);
  const game = w.state.game!;
  for (const prompt of game.prompts) {
    for (const id of prompt.authorIds) {
      send(w, {
        type: 'ANSWER_SUBMITTED',
        playerId: id,
        promptId: prompt.id,
        text: `${id} كذبة ${prompt.id}`,
      });
    }
  }
}

describe('«عن الشلّة» rounds', () => {
  it('the last fact is worth ×3 alone; the rest split over ×1 and ×2', () => {
    const shape = (n: number) => groupRounds(n).map((r) => [r.multiplier, r.questions]);
    expect(shape(0)).toEqual([]);
    expect(shape(1)).toEqual([[3, 1]]);
    expect(shape(2)).toEqual([
      [1, 1],
      [3, 1],
    ]);
    expect(shape(3)).toEqual([
      [1, 1],
      [2, 1],
      [3, 1],
    ]);
    expect(shape(8)).toEqual([
      [1, 4],
      [2, 3],
      [3, 1],
    ]);
  });
});

describe('«عن الشلّة» lobby', () => {
  it('the host or VIP picks where the questions come from, in the lobby only', () => {
    const w = writing();
    expect(toRoomView(w.state, w.now).liarSource).toBe('GROUP');
    expect(attempt(w, { type: 'LIAR_SOURCE_SELECTED', actor: HOST, source: 'BUILTIN' })).toBe(
      'WRONG_PHASE',
    );

    const fresh: World = {
      state: createRoom({ code: 'BCDF', hostTokenHash: 'h', hostSocketId: 'h' }, { now: 0 }),
      now: 0,
    };
    expect(fresh.state.liarSource).toBe('BUILTIN');
    send(fresh, {
      type: 'PLAYER_JOINED',
      playerId: 'v',
      nickname: 'v',
      tokenHash: 'v',
      socketId: 's1',
    });
    send(fresh, {
      type: 'PLAYER_JOINED',
      playerId: 'x',
      nickname: 'x',
      tokenHash: 'x',
      socketId: 's2',
    });
    const notVip = { role: 'player', playerId: 'x' } as const;
    expect(attempt(fresh, { type: 'LIAR_SOURCE_SELECTED', actor: notVip, source: 'GROUP' })).toBe(
      'NOT_ALLOWED',
    );
    const vip = { role: 'player', playerId: 'v' } as const;
    expect(attempt(fresh, { type: 'LIAR_SOURCE_SELECTED', actor: vip, source: 'GROUP' })).toBe(
      null,
    );
  });
});

describe('«عن الشلّة» fact writing', () => {
  it('starts with everyone writing a fact, on a timer, with no round yet', () => {
    const w = writing();
    expect(w.state.phase).toBe('FACT_WRITING');
    expect(w.state.deadline).toBe(w.now + T.factWritingMs);
    const view = toRoomView(w.state, w.now).game!;
    expect(view).toMatchObject({ round: 0, roundCount: 0, answeredPlayerIds: [] });
    expect(view.pack.title).toBe(GROUP_FACTS_TITLE);
    // The built-in questions aren't played (yet), so they don't count as used.
    expect(w.state.usedPackIds).not.toContain(TEST_TRIVIA.id);

    send(w, fact('a'));
    expect(toRoomView(w.state, w.now).game!.answeredPlayerIds).toEqual(['a']);
  });

  it('checks each fact: the hidden part must be in it, the lie must be a lie, one each', () => {
    const w = writing();
    expect(attempt(w, fact('a', 'بخاف من البسينات', 'الكلاب'))).toBe('FACT_INVALID');
    expect(attempt(w, fact('a', 'بخاف من البسينات', 'بخاف من البسينات'))).toBe('FACT_INVALID');
    expect(attempt(w, fact('a', 'عندي 7 قطط', '7', '٧'))).toBe('ANSWER_IS_TRUE');
    expect(attempt(w, fact('a'))).toBe(null);
    expect(attempt(w, fact('a'))).toBe('ALREADY_SUBMITTED');
    expect(attempt(w, fact('zz'))).toBe('NOT_IN_ROOM');
  });

  it('keeps the facts secret: nothing about them reaches a screen before they are played', () => {
    const w = writing();
    send(w, fact('a', 'أنا بحب المكدوس مع البوظة', 'المكدوس', 'المحشي'));
    const everything = JSON.stringify([toRoomView(w.state, w.now), toMeView(w.state, 'b')]);
    expect(everything).not.toMatch(/المكدوس|المحشي|البوظة/);
  });

  it('once everyone has written: one question per fact, nobody answers or votes on their own', () => {
    const w = writing();
    send(w, fact('a', 'a ركب جمل 3 مرات', '3', '5'));
    send(w, fact('b', 'b بيعرف يصفّر بـ 2 أصابع', '2', '4'));
    send(w, fact('c', 'c نام 14 ساعة ورا بعض', '14', '20'));
    expect(w.state.phase).toBe('ROUND_INTRO');
    expect(w.state.game!.rounds).toEqual(groupRounds(3));

    const asked: string[] = [];
    for (let round = 1; round <= 3; round++) {
      const [prompt] = w.state.game!.prompts;
      expect(w.state.game!.prompts).toHaveLength(1);
      const owner = prompt!.ownerId!;
      asked.push(owner);
      expect(prompt!.text).toContain('___');
      expect(prompt!.authorIds).toEqual(['a', 'b', 'c'].filter((id) => id !== owner));

      tick(w);
      // The owner has nothing to write; the phones say whose fact it is.
      expect(toMeView(w.state, owner).prompts).toEqual([]);
      const other = prompt!.authorIds[0]!;
      expect(toMeView(w.state, other).prompts[0]!.aboutPlayerId).toBe(owner);
      expect(
        attempt(w, { type: 'ANSWER_SUBMITTED', playerId: owner, promptId: prompt!.id, text: 'x' }),
      ).toBe('NOT_ALLOWED');

      answerAll(w);
      expect(w.state.phase).toBe('VOTING');
      const m = w.state.game!.matchups[0]!;
      expect(m.voterIds).not.toContain(owner);
      expect(toRoomView(w.state, w.now).game!.matchup!.aboutPlayerId).toBe(owner);
      // The owner's lie is theirs, a player's card; no built-in fake.
      expect(m.answers.filter((a) => a.kind === 'DECOY')).toEqual([]);
      expect(m.answers.find((a) => a.authorIds.includes(owner))!.kind).toBe('PLAYER');
      expect(toMeView(w.state, owner).voting!.canVote).toBe(false);

      while (w.state.phase !== 'ROUND_RESULTS') tick(w);
      if (round < 3) tick(w);
    }
    expect(asked.sort()).toEqual(['a', 'b', 'c']);
    tick(w);
    expect(w.state.phase).toBe('GAME_OVER');
    // One-off questions: nothing to remember for "play again".
    expect(w.state.askedContent).toEqual([]);
  });

  it('pays the owner for every player their lie fools, and the finders for the truth', () => {
    const w = writing();
    send(w, fact('a', 'a ركب جمل 3 مرات', '3', '5'));
    tick(w); // b and c wrote nothing: just a's question, worth ×3
    expect(w.state.game!.rounds).toEqual([{ kind: 'LIAR', multiplier: 3, questions: 1 }]);
    answerAll(w);
    const m = w.state.game!.matchups[0]!;
    const lieOfA = m.answers.find((x) => x.authorIds.includes('a'))!;
    const truth = m.answers.find((x) => x.kind === 'TRUTH')!;
    send(w, { type: 'VOTE_CAST', playerId: 'b', answerId: lieOfA.id });
    send(w, { type: 'VOTE_CAST', playerId: 'c', answerId: truth.id });
    expect(w.state.phase).toBe('MATCHUP_REVEAL');
    const scores = Object.fromEntries(w.state.players.map((p) => [p.id, p.score]));
    expect(scores).toEqual({ a: 100 * 3, b: 0, c: 200 * 3 });
  });

  it('a player who copies the owner’s lie shares that card (and its points)', () => {
    const w = writing();
    send(w, fact('a', 'a ركب جمل 3 مرات', '3', '5'));
    tick(w);
    tick(w); // into ANSWERING
    const prompt = w.state.game!.prompts[0]!;
    send(w, { type: 'ANSWER_SUBMITTED', playerId: 'b', promptId: prompt.id, text: '5' });
    send(w, { type: 'ANSWER_SUBMITTED', playerId: 'c', promptId: prompt.id, text: '9' });
    const shared = w.state.game!.matchups[0]!.answers.find((x) => x.text === '5')!;
    expect(shared.authorIds).toEqual(['a', 'b']);
  });

  it('the last writer going offline ends the writing early', () => {
    const w = writing();
    send(w, fact('a'));
    send(w, fact('b'));
    send(w, { type: 'SOCKET_DISCONNECTED', socketId: 's-c' });
    expect(w.state.phase).toBe('ROUND_INTRO');
    expect(w.state.game!.rounds).toEqual(groupRounds(2));
  });

  it('if nobody writes a fact, plays the built-in questions instead', () => {
    const w = writing();
    tick(w);
    expect(w.state.phase).toBe('ROUND_INTRO');
    const game = w.state.game!;
    expect(game.facts).toBeNull();
    expect(game.rounds).toEqual(LIAR_ROUNDS);
    expect(game.prompts.every((p) => p.ownerId === null && p.authorIds.length === 3)).toBe(true);
    expect(w.state.usedPackIds).toContain(TEST_TRIVIA.id);
    expect(toRoomView(w.state, w.now).game!.pack.title).toBe(TEST_TRIVIA.title);
  });
});
