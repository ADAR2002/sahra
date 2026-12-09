import type { GameMode } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { startEvent, TEST_PACK, TEST_TRIVIA } from '../../test/game-fixtures.js';
import type { PartyFacts } from './commentary.js';
import { contentKey } from './flow.js';
import { createRoom, reduce, type ReduceResult } from './room.reducer.js';
import type { RoomEffect, RoomEvent, RoomState } from './room.state.js';
import { toRoomView } from './room.view.js';
import { LIAR_ROUNDS, triviaQuestionsIn } from './rules.js';
import { DEFAULT_TIMINGS as T } from './timings.js';

// «مين الكذّاب؟» as a game of its own: the round engine with trivia-only rounds.

const HOST = { role: 'host' } as const;

interface World {
  state: RoomState;
  now: number;
  effects: RoomEffect[];
}

function ok(result: ReduceResult) {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result;
}

function send(w: World, event: RoomEvent): void {
  const r = ok(reduce(w.state, event, { now: w.now }));
  w.state = r.state;
  w.effects.push(...r.effects);
}

function lobby(ids: string[], mode: GameMode = 'LIAR'): World {
  const w: World = {
    state: createRoom({ code: 'BCDF', hostTokenHash: 'h', hostSocketId: 'host' }, { now: 1_000 }),
    now: 1_000,
    effects: [],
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
  return w;
}

function tick(w: World): void {
  const deadline = w.state.deadline;
  if (deadline === null) throw new Error(`no deadline in ${w.state.phase}`);
  w.now = deadline;
  send(w, { type: 'DEADLINE_REACHED', deadline });
}

/** Plays phases until `until` (or GAME_OVER): everyone writes a fake, everyone votes. */
function playUntil(w: World, until: (w: World) => boolean = () => false): void {
  for (let guard = 0; guard < 300 && w.state.phase !== 'GAME_OVER' && !until(w); guard++) {
    const game = w.state.game!;
    if (w.state.phase === 'ANSWERING') {
      for (const p of w.state.players) {
        for (const prompt of game.prompts.filter((pr) => pr.authorIds.includes(p.id))) {
          const text = `${p.id} fake ${prompt.id}`;
          send(w, { type: 'ANSWER_SUBMITTED', playerId: p.id, promptId: prompt.id, text });
        }
      }
    } else if (w.state.phase === 'VOTING') {
      const m = game.matchups[game.matchupIndex]!;
      for (const voter of m.voterIds) {
        if (w.state.phase !== 'VOTING') break;
        const pick = m.answers.find((a) => !a.authorIds.includes(voter))!;
        send(w, { type: 'VOTE_CAST', playerId: voter, answerId: pick.id });
      }
    } else {
      tick(w);
    }
  }
}

const askedQuestions = (w: World) => w.state.game!.prompts.map((p) => p.text);

describe('«مين الكذّاب؟» mode', () => {
  it('plays three trivia rounds: 3, 3, then 1 last question, worth ×1, ×2, ×3', () => {
    const w = lobby(['a', 'b', 'c']);
    send(w, startEvent(HOST));
    const rounds: { kind: string; questions: number; multiplier: number; count: number }[] = [];
    const seen = new Set<string>();

    for (let round = 1; round <= 3; round++) {
      expect(w.state.phase).toBe('ROUND_INTRO');
      const view = toRoomView(w.state, w.now).game!;
      rounds.push({
        kind: view.roundKind,
        questions: w.state.game!.prompts.length,
        multiplier: view.multiplier,
        count: view.roundCount,
      });
      for (const q of askedQuestions(w)) seen.add(q);
      // Everyone writes a fake for every question of the round.
      for (const p of w.state.game!.prompts) expect(p.authorIds).toEqual(['a', 'b', 'c']);
      playUntil(w, (x) => x.state.phase === 'ROUND_RESULTS');
      if (round < 3) tick(w);
    }
    expect(rounds).toEqual([
      { kind: 'LIAR', questions: 3, multiplier: 1, count: 3 },
      { kind: 'LIAR', questions: 3, multiplier: 2, count: 3 },
      { kind: 'LIAR', questions: 1, multiplier: 3, count: 3 },
    ]);
    expect(seen.size).toBe(triviaQuestionsIn(LIAR_ROUNDS)); // 7, none twice
    tick(w);
    expect(w.state.phase).toBe('GAME_OVER');
  });

  it('gives more time to write when the round has more questions', () => {
    const w = lobby(['a', 'b', 'c']);
    send(w, startEvent(HOST));
    tick(w);
    expect(w.state.deadline).toBe(w.now + T.liarAnsweringBaseMs + 3 * T.liarAnsweringPerQuestionMs);
    playUntil(w, (x) => x.state.game!.round === 3 && x.state.phase === 'ANSWERING');
    expect(w.state.deadline).toBe(w.now + T.liarAnsweringBaseMs + T.liarAnsweringPerQuestionMs);
  });

  it('needs no prompt pack, and only the trivia pack counts as played', () => {
    const w = lobby(['a', 'b', 'c']);
    send(w, { ...startEvent(HOST), pack: { ...TEST_PACK, prompts: [] } } as RoomEvent);
    expect(w.state.phase).toBe('ROUND_INTRO');
    expect(w.state.usedPackIds).toEqual([TEST_TRIVIA.id]);
  });

  it('the screen shows where the questions come from, not a prompt pack', () => {
    const w = lobby(['a', 'b', 'c']);
    send(w, startEvent(HOST));
    expect(toRoomView(w.state, w.now).game!.pack).toEqual({
      title: TEST_TRIVIA.title,
      source: 'static',
    });
  });

  it('starts with 3 players, like the party game', () => {
    const w = lobby(['a', 'b']);
    const r = reduce(w.state, startEvent(HOST), { now: w.now });
    expect(r.ok ? null : r.error.code).toBe('NOT_ENOUGH_PLAYERS');
  });

  it('the host speaks after each round and at the end, knowing there are 3 rounds', () => {
    const w = lobby(['a', 'b', 'c']);
    send(w, startEvent(HOST));
    playUntil(w);
    const facts = w.effects
      .filter((e) => e.type === 'COMMENTARY')
      .map((e) => e.facts as PartyFacts);
    expect(facts.map((f) => [f.moment, f.round, f.totalRounds, f.roundKind])).toEqual([
      ['ROUND_END', 1, 3, 'LIAR'],
      ['ROUND_END', 2, 3, 'LIAR'],
      ['ROUND_END', 3, 3, 'LIAR'],
      ['GAME_OVER', 3, 3, 'LIAR'],
    ]);
    expect(facts.every((f) => f.truthFound !== null)).toBe(true);
  });
});

describe('no repeated questions on "play again"', () => {
  function playGame(w: World): Set<string> {
    send(w, startEvent(HOST, w.now));
    const asked = new Set<string>();
    playUntil(w, (x) => {
      if (x.state.phase === 'ROUND_INTRO') for (const q of askedQuestions(x)) asked.add(q);
      return false;
    });
    send(w, { type: 'GAME_RESTARTED', actor: HOST });
    return asked;
  }

  it('asks every new question of the pack before repeating any', () => {
    const w = lobby(['a', 'b', 'c']);
    const first = playGame(w); // 7 of the pack's 10
    const second = playGame(w);
    const firstThreeOfSecond = [...second].slice(0, 3);
    expect(firstThreeOfSecond.filter((q) => first.has(q))).toEqual([]);
    expect(new Set([...first, ...firstThreeOfSecond]).size).toBe(TEST_TRIVIA.questions.length);
  });

  it('remembers across modes: the party game’s questions come last in «مين الكذّاب؟»', () => {
    const w = lobby(['a', 'b', 'c'], 'PARTY');
    const party = playGame(w); // 2 questions
    send(w, { type: 'MODE_SELECTED', actor: HOST, mode: 'LIAR' });
    const liar = playGame(w); // 7 of the 8 left
    expect([...liar].filter((q) => party.has(q))).toEqual([]);
    expect(w.state.askedContent).toContain(contentKey(TEST_TRIVIA.id, 'q0'));
  });

  it('the party game’s prompts don’t repeat either', () => {
    const w = lobby(['a', 'b', 'c'], 'PARTY');
    const prompts = (asked: Set<string>) => [...asked].filter((q) => q.startsWith('prompt'));
    const first = prompts(playGame(w)); // 3 pairs + 1 final, of the pack's 20
    const second = prompts(playGame(w));
    expect(first).toHaveLength(4);
    expect(second).toHaveLength(4);
    expect(second.filter((q) => first.includes(q))).toEqual([]);
    expect(w.state.askedContent).toHaveLength(8 + 4); // 8 prompts + 2×2 trivia
  });

  it('keys questions by pack too: q01 of another pack is a different question', () => {
    expect(contentKey('pack-a', 'q01')).not.toBe(contentKey('pack-b', 'q01'));
  });
});
