import { describe, expect, it } from 'vitest';
import { startEvent } from '../../test/game-fixtures.js';
import { createRoom, reduce, type ReduceResult } from './room.reducer.js';
import type { PartyFacts } from './commentary.js';
import type { RoomEffect, RoomEvent, RoomState } from './room.state.js';
import { toMeView, toRoomView } from './room.view.js';
import { LIAR_POINTS } from './rules.js';
import { DEFAULT_TIMINGS as T } from './timings.js';

// ── harness ────────────────────────────────────────────────────────────────
// A tiny "game driver": the clock only moves when a deadline fires, exactly
// like the real server, but with no timers, sockets or Redis.

const START = 1_000;
const HOST = { role: 'host' } as const;

interface World {
  state: RoomState;
  now: number;
  /** Every effect the reducer asked for, in order. */
  effects: RoomEffect[];
}

function newWorld(ids: string[], seed = 42): World {
  let state = createRoom(
    { code: 'BCDF', hostTokenHash: 'h', hostSocketId: 'host' },
    { now: START },
  );
  for (const id of ids) {
    state = ok(
      reduce(
        state,
        { type: 'PLAYER_JOINED', playerId: id, nickname: id, tokenHash: id, socketId: `s-${id}` },
        { now: START },
      ),
    ).state;
  }
  const world: World = { state, now: START, effects: [] };
  send(world, startEvent(HOST, seed));
  return world;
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

function attempt(w: World, event: RoomEvent): string | null {
  const r = reduce(w.state, event, { now: w.now });
  if (!r.ok) return r.error.code;
  w.state = r.state;
  w.effects.push(...r.effects);
  return null;
}

/** Let the current phase's timer run out. */
function tick(w: World): void {
  const deadline = w.state.deadline;
  if (deadline === null) throw new Error(`no deadline in ${w.state.phase}`);
  w.now = deadline;
  send(w, { type: 'DEADLINE_REACHED', deadline });
}

function promptsOf(w: World, playerId: string) {
  return w.state.game!.prompts.filter((p) => p.authorIds.includes(playerId));
}

function answer(w: World, playerId: string): void {
  for (const p of promptsOf(w, playerId)) {
    send(w, { type: 'ANSWER_SUBMITTED', playerId, promptId: p.id, text: `${playerId}:${p.id}` });
  }
}

function matchup(w: World) {
  return w.state.game!.matchups[w.state.game!.matchupIndex]!;
}

/** Every eligible voter picks the first answer that isn't their own. */
function voteAll(w: World, except: string[] = []): void {
  const m = matchup(w);
  for (const voter of m.voterIds) {
    if (except.includes(voter) || w.state.phase !== 'VOTING') continue;
    const pick = m.answers.find((a) => a.text !== null && !a.authorIds.includes(voter))!;
    send(w, { type: 'VOTE_CAST', playerId: voter, answerId: pick.id });
  }
}

const disconnect = (w: World, id: string) =>
  send(w, { type: 'SOCKET_DISCONNECTED', socketId: `s-${id}` });

/** Plays every remaining phase with full participation until GAME_OVER. */
function playToEnd(w: World): void {
  for (let guard = 0; guard < 200 && w.state.phase !== 'GAME_OVER'; guard++) {
    switch (w.state.phase) {
      case 'ANSWERING':
        for (const p of w.state.players) answer(w, p.id);
        break;
      case 'VOTING':
        voteAll(w);
        break;
      default:
        tick(w);
    }
  }
}

// ── tests ──────────────────────────────────────────────────────────────────

describe('starting a game', () => {
  it('goes to the round 1 intro with a deadline, every player on 2 prompts', () => {
    const w = newWorld(['a', 'b', 'c', 'd']);
    expect(w.state.phase).toBe('ROUND_INTRO');
    expect(w.state.deadline).toBe(START + T.roundIntroMs);
    expect(w.state.game!.round).toBe(1);
    expect(w.state.game!.prompts).toHaveLength(4);
    for (const id of ['a', 'b', 'c', 'd']) expect(promptsOf(w, id)).toHaveLength(2);
  });

  it('opens answering when the intro ends', () => {
    const w = newWorld(['a', 'b', 'c']);
    tick(w);
    expect(w.state.phase).toBe('ANSWERING');
    expect(w.state.deadline).toBe(w.now + T.answeringMs);
  });

  it('is deterministic: same seed and events → identical game', () => {
    const a = newWorld(['a', 'b', 'c', 'd'], 9);
    const b = newWorld(['a', 'b', 'c', 'd'], 9);
    playToEnd(a);
    playToEnd(b);
    expect(a.state).toEqual(b.state);
  });
});

describe('deadlines', () => {
  it('ignores a stale deadline (returns the very same state)', () => {
    const w = newWorld(['a', 'b', 'c']);
    const before = w.state;
    const r = ok(reduce(before, { type: 'DEADLINE_REACHED', deadline: 123 }, { now: 99_999 }));
    expect(r.state).toBe(before);
  });

  it('a deadline that already fired cannot fire twice', () => {
    const w = newWorld(['a', 'b', 'c']);
    const introDeadline = w.state.deadline!;
    tick(w);
    const answering = w.state;
    send(w, { type: 'DEADLINE_REACHED', deadline: introDeadline });
    expect(w.state).toBe(answering);
  });
});

describe('answering', () => {
  it('rejects answers to a prompt that is not yours, twice, or outside ANSWERING', () => {
    const w = newWorld(['a', 'b', 'c']);
    const [mine] = promptsOf(w, 'a');
    const notMine = w.state.game!.prompts.find((p) => !p.authorIds.includes('a'))!;
    const submit = (promptId: string): RoomEvent => ({
      type: 'ANSWER_SUBMITTED',
      playerId: 'a',
      promptId,
      text: 'x',
    });

    expect(attempt(w, submit(mine!.id))).toBe('WRONG_PHASE'); // still the intro
    tick(w);
    expect(attempt(w, submit(notMine.id))).toBe('NOT_ALLOWED');
    expect(attempt(w, submit(mine!.id))).toBeNull();
    expect(attempt(w, submit(mine!.id))).toBe('ALREADY_SUBMITTED');
  });

  it('moves on as soon as everyone has answered', () => {
    const w = newWorld(['a', 'b', 'c']);
    tick(w);
    answer(w, 'a');
    answer(w, 'b');
    expect(w.state.phase).toBe('ANSWERING');
    answer(w, 'c');
    expect(w.state.phase).toBe('VOTING');
    expect(w.state.deadline).toBe(w.now + T.votingMs);
    expect(w.state.game!.matchups).toHaveLength(3);
  });

  it("doesn't wait for a disconnected player; their missing answers are forfeits", () => {
    const w = newWorld(['a', 'b', 'c', 'd']);
    tick(w);
    disconnect(w, 'd');
    for (const id of ['a', 'b', 'c']) answer(w, id);
    expect(w.state.phase).not.toBe('ANSWERING');

    const withD = w.state.game!.matchups.filter((m) =>
      m.answers.some((a) => a.authorIds.includes('d')),
    );
    expect(withD).toHaveLength(2);
    for (const m of withD) {
      expect(m.answers.find((a) => a.authorIds.includes('d'))!.text).toBeNull();
    }
  });

  it('the last missing player disconnecting ends answering', () => {
    const w = newWorld(['a', 'b', 'c']);
    tick(w);
    answer(w, 'a');
    answer(w, 'b');
    disconnect(w, 'c');
    expect(w.state.phase).not.toBe('ANSWERING');
  });

  it('never advances early when nobody is connected', () => {
    const w = newWorld(['a', 'b', 'c']);
    tick(w);
    const deadline = w.state.deadline;
    for (const id of ['a', 'b', 'c']) disconnect(w, id);
    expect(w.state.phase).toBe('ANSWERING');
    expect(w.state.deadline).toBe(deadline);
  });

  it('nobody answers → straight to round results', () => {
    const w = newWorld(['a', 'b', 'c']);
    tick(w);
    tick(w);
    expect(w.state.phase).toBe('ROUND_RESULTS');
    expect(w.state.game!.matchups).toHaveLength(0);
  });

  it('a forfeit skips voting and gives the win bonus', () => {
    const w = newWorld(['a', 'b', 'c']);
    tick(w);
    answer(w, 'a'); // b and c answer nothing
    tick(w);
    // Find a matchup where only a answered: it is revealed with no voting.
    expect(w.state.phase).toBe('MATCHUP_REVEAL');
    const m = matchup(w);
    expect(m.result!.forfeit).toBe(true);
    expect(w.state.players.find((p) => p.id === 'a')!.score).toBe(100);
  });
});

describe('voting', () => {
  function toVoting(ids = ['a', 'b', 'c', 'd']) {
    const w = newWorld(ids);
    tick(w);
    for (const id of ids) answer(w, id);
    expect(w.state.phase).toBe('VOTING');
    return w;
  }

  it('authors cannot vote on their own prompt; voters vote once', () => {
    const w = toVoting();
    const m = matchup(w);
    const [author] = m.answers.flatMap((a) => a.authorIds);
    const voter = m.voterIds[0]!;
    const answerId = m.answers[0]!.id;

    expect(attempt(w, { type: 'VOTE_CAST', playerId: author!, answerId })).toBe('NOT_ALLOWED');
    expect(attempt(w, { type: 'VOTE_CAST', playerId: voter, answerId })).toBeNull();
    expect(attempt(w, { type: 'VOTE_CAST', playerId: voter, answerId })).toBe('ALREADY_SUBMITTED');
    expect(attempt(w, { type: 'VOTE_CAST', playerId: m.voterIds[1]!, answerId: 'nope' })).toBe(
      'NOT_ALLOWED',
    );
  });

  it('reveals once every connected voter has voted, and adds points', () => {
    const w = toVoting();
    voteAll(w);
    expect(w.state.phase).toBe('MATCHUP_REVEAL');
    const total = w.state.players.reduce((sum, p) => sum + p.score, 0);
    // 2 voters on the same answer: 200 + 100 win + 250 sweep.
    expect(total).toBe(550);
    expect(Object.values(w.state.game!.roundPoints).reduce((a, b) => a + b, 0)).toBe(550);
  });

  it('the last voter disconnecting triggers the reveal', () => {
    const w = toVoting();
    const [first, last] = matchup(w).voterIds;
    voteAll(w, [last!]);
    expect(w.state.phase).toBe('VOTING');
    expect(first).toBeDefined();
    disconnect(w, last!);
    expect(w.state.phase).toBe('MATCHUP_REVEAL');
  });

  it('walks through every matchup, then the round results', () => {
    const w = toVoting(['a', 'b', 'c']);
    for (let i = 0; i < 3; i++) {
      expect(w.state.game!.matchupIndex).toBe(i);
      voteAll(w);
      tick(w); // reveal → next
    }
    expect(w.state.phase).toBe('ROUND_RESULTS');
  });
});

describe('round 2: مين الكذّاب (LIAR)', () => {
  /** Plays round 1 with everyone, then stops at the round 2 intro. */
  function toLiar(ids = ['a', 'b', 'c']) {
    const w = newWorld(ids);
    while (w.state.game!.round < 2) {
      if (w.state.phase === 'ANSWERING') for (const id of ids) answer(w, id);
      else if (w.state.phase === 'VOTING') voteAll(w);
      else tick(w);
    }
    return w;
  }

  /** At ANSWERING, every player has written their fakes. */
  function toLiarVoting(ids = ['a', 'b', 'c']) {
    const w = toLiar(ids);
    tick(w);
    for (const id of ids) answer(w, id);
    return w;
  }

  const kindOf = (w: World, kind: 'PLAYER' | 'TRUTH' | 'DECOY') =>
    matchup(w).answers.filter((a) => a.kind === kind);

  it('asks everyone the same 2 questions, with the truth kept on the server', () => {
    const w = toLiar();
    expect(w.state.phase).toBe('ROUND_INTRO');
    const prompts = w.state.game!.prompts;
    expect(prompts).toHaveLength(2);
    for (const p of prompts) {
      expect(p.authorIds).toEqual(['a', 'b', 'c']);
      expect(p.truth?.answer).toMatch(/^truth /);
    }
    tick(w);
    expect(w.state.deadline).toBe(w.now + T.liarAnsweringBaseMs + 2 * T.liarAnsweringPerQuestionMs);
    // The phone gets the question, never the answer.
    expect(JSON.stringify(toMeView(w.state, 'a'))).not.toMatch(/truth|decoy/);
  });

  it('rejects a "fake" that is really the truth, in any spelling', () => {
    const w = toLiar();
    tick(w);
    const p = w.state.game!.prompts[0]!;
    const n = p.truth!.answer.split(' ')[1];
    for (const text of [`truth ${n}`, `  TRUTH   ${n}!`, `real ${n}`]) {
      expect(attempt(w, { type: 'ANSWER_SUBMITTED', playerId: 'a', promptId: p.id, text })).toBe(
        'ANSWER_IS_TRUE',
      );
    }
    expect(
      attempt(w, { type: 'ANSWER_SUBMITTED', playerId: 'a', promptId: p.id, text: 'a lie' }),
    ).toBeNull();
  });

  it('shows every fake, the AI fake and the truth; everyone votes', () => {
    const w = toLiarVoting();
    expect(w.state.phase).toBe('VOTING');
    expect(kindOf(w, 'PLAYER')).toHaveLength(3);
    expect(kindOf(w, 'TRUTH')).toHaveLength(1);
    expect(kindOf(w, 'DECOY')).toHaveLength(1);
    expect(matchup(w).voterIds).toEqual(['a', 'b', 'c']);
  });

  it("you can't pick your own fake", () => {
    const w = toLiarVoting();
    const mine = matchup(w).answers.find((a) => a.authorIds.includes('a'))!;
    expect(attempt(w, { type: 'VOTE_CAST', playerId: 'a', answerId: mine.id })).toBe('NOT_ALLOWED');
  });

  it('identical fakes share one card; a fake equal to the AI fake replaces it', () => {
    const w = toLiar();
    tick(w);
    const [q1, q2] = w.state.game!.prompts;
    const write = (playerId: string, promptId: string, text: string) =>
      send(w, { type: 'ANSWER_SUBMITTED', playerId, promptId, text });
    write('a', q1!.id, 'same lie');
    write('b', q1!.id, 'Same  Lie!');
    write('c', q1!.id, q1!.truth!.decoy);
    for (const id of ['a', 'b', 'c']) write(id, q2!.id, `${id} lie`);

    const players = kindOf(w, 'PLAYER');
    expect(players.map((a) => a.authorIds)).toEqual(expect.arrayContaining([['a', 'b'], ['c']]));
    expect(kindOf(w, 'DECOY')).toHaveLength(0);
  });

  it('scores ×2: the truth pays the finder, a fake pays its authors, the AI fake pays nobody', () => {
    const w = toLiarVoting();
    const truth = kindOf(w, 'TRUTH')[0]!;
    const decoy = kindOf(w, 'DECOY')[0]!;
    const fakeOfC = matchup(w).answers.find((a) => a.authorIds.includes('c'))!;
    const before = Object.fromEntries(w.state.players.map((p) => [p.id, p.score]));

    send(w, { type: 'VOTE_CAST', playerId: 'a', answerId: truth.id });
    send(w, { type: 'VOTE_CAST', playerId: 'b', answerId: fakeOfC.id });
    send(w, { type: 'VOTE_CAST', playerId: 'c', answerId: decoy.id });

    expect(w.state.phase).toBe('MATCHUP_REVEAL');
    expect(w.state.deadline).toBe(w.now + T.liarRevealMs);
    const gained = (id: string) => w.state.players.find((p) => p.id === id)!.score - before[id]!;
    expect(gained('a')).toBe(LIAR_POINTS.TRUTH * 2);
    expect(gained('b')).toBe(0);
    expect(gained('c')).toBe(LIAR_POINTS.FOOLED * 2);
  });

  it('nobody writing a fake still leaves the truth and the AI fake to choose from', () => {
    const w = toLiar();
    tick(w);
    tick(w); // answering time runs out
    expect(w.state.phase).toBe('VOTING');
    expect(
      matchup(w)
        .answers.map((a) => a.kind)
        .sort(),
    ).toEqual(['DECOY', 'TRUTH']);
  });

  it('the reveal labels the truth and the AI fake; nothing leaks before it', () => {
    const w = toLiarVoting();
    const during = toRoomView(w.state, w.now).game!.matchup!;
    expect(JSON.stringify(during)).not.toMatch(/TRUTH|DECOY|kind/);
    voteAll(w);
    const after = toRoomView(w.state, w.now).game!.matchup!;
    expect(after.answers.map((a) => a.reveal!.kind).sort()).toEqual([
      'DECOY',
      'PLAYER',
      'PLAYER',
      'PLAYER',
      'TRUTH',
    ]);
    expect(toRoomView(w.state, w.now).game!.roundKind).toBe('LIAR');
  });
});

describe('final round and game over', () => {
  function toFinal(ids = ['a', 'b', 'c']) {
    const w = newWorld(ids);
    while (w.state.game!.round < 3) {
      if (w.state.phase === 'ANSWERING') for (const id of ids) answer(w, id);
      else if (w.state.phase === 'VOTING') voteAll(w);
      else tick(w);
    }
    return w;
  }

  it('everyone answers the same prompt with more time, then everyone votes', () => {
    const w = toFinal();
    expect(w.state.game!.prompts).toHaveLength(1);
    tick(w);
    expect(w.state.deadline).toBe(w.now + T.finalAnsweringMs);
    for (const id of ['a', 'b', 'c']) answer(w, id);
    expect(w.state.phase).toBe('VOTING');
    expect(matchup(w).voterIds).toEqual(['a', 'b', 'c']);
  });

  it("you can't vote for your own answer in the final", () => {
    const w = toFinal();
    tick(w);
    for (const id of ['a', 'b', 'c']) answer(w, id);
    const own = matchup(w).answers.find((a) => a.authorIds.includes('a'))!;
    expect(attempt(w, { type: 'VOTE_CAST', playerId: 'a', answerId: own.id })).toBe('NOT_ALLOWED');
  });

  it('ends in GAME_OVER with no deadline, and scores add up to the round points', () => {
    const w = newWorld(['a', 'b', 'c', 'd']);
    const roundTotals: number[] = [];
    for (let guard = 0; guard < 200 && w.state.phase !== 'GAME_OVER'; guard++) {
      if (w.state.phase === 'ROUND_RESULTS') {
        roundTotals.push(Object.values(w.state.game!.roundPoints).reduce((a, b) => a + b, 0));
      }
      if (w.state.phase === 'ANSWERING') for (const p of w.state.players) answer(w, p.id);
      else if (w.state.phase === 'VOTING') voteAll(w);
      else tick(w);
    }
    expect(w.state.phase).toBe('GAME_OVER');
    expect(w.state.deadline).toBeNull();
    const finalTotal = w.state.players.reduce((sum, p) => sum + p.score, 0);
    expect(roundTotals).toHaveLength(3);
    expect(finalTotal).toBe(roundTotals.reduce((a, b) => a + b, 0));
  });

  it('play again: back to the lobby, scores reset; only from GAME_OVER, only host/VIP', () => {
    const w = newWorld(['a', 'b', 'c']);
    expect(attempt(w, { type: 'GAME_RESTARTED', actor: HOST })).toBe('WRONG_PHASE');
    playToEnd(w);
    const asB = { role: 'player', playerId: 'b' } as const;
    expect(attempt(w, { type: 'GAME_RESTARTED', actor: asB })).toBe('NOT_ALLOWED');
    send(w, { type: 'GAME_RESTARTED', actor: { role: 'player', playerId: 'a' } });
    expect(w.state).toMatchObject({ phase: 'LOBBY', game: null, deadline: null });
    expect(w.state.players.map((p) => p.score)).toEqual([0, 0, 0]);
  });
});

describe('what clients get to see', () => {
  it('during voting the shared view never says who wrote what', () => {
    const w = newWorld(['a', 'b', 'c']);
    tick(w);
    for (const id of ['a', 'b', 'c']) answer(w, id);
    const view = toRoomView(w.state, w.now);
    expect(view.game!.matchup!.answers.every((a) => a.reveal === null)).toBe(true);
    expect(JSON.stringify(view)).not.toMatch(/authorId/);
  });

  it('the reveal shows authors, voters and points', () => {
    const w = newWorld(['a', 'b', 'c']);
    tick(w);
    for (const id of ['a', 'b', 'c']) answer(w, id);
    voteAll(w);
    const answers = toRoomView(w.state, w.now).game!.matchup!.answers;
    expect(answers.every((a) => a.reveal !== null)).toBe(true);
    expect(answers.flatMap((a) => a.reveal!.voterIds)).toHaveLength(1);
  });

  it('a player only ever sees their own prompts', () => {
    const w = newWorld(['a', 'b', 'c', 'd']);
    tick(w);
    const me = toMeView(w.state, 'a');
    expect(me.prompts.map((p) => p.promptId).sort()).toEqual(
      promptsOf(w, 'a')
        .map((p) => p.id)
        .sort(),
    );
    answer(w, 'a');
    expect(toMeView(w.state, 'a').prompts.every((p) => p.answer !== null)).toBe(true);
  });

  it('tells authors they cannot vote, and voters which answer is theirs in the final', () => {
    const w = newWorld(['a', 'b', 'c']);
    tick(w);
    for (const id of ['a', 'b', 'c']) answer(w, id);
    const m = matchup(w);
    const author = m.answers[0]!.authorIds[0]!;
    expect(toMeView(w.state, author).voting).toMatchObject({ canVote: false });
    expect(toMeView(w.state, m.voterIds[0]!).voting).toMatchObject({
      canVote: true,
      myVote: null,
    });
  });
});

describe('AI host moments (COMMENTARY effects)', () => {
  const spoken = (w: World): PartyFacts[] =>
    w.effects.flatMap((e) => (e.type === 'COMMENTARY' ? [e.facts as PartyFacts] : []));

  /** Plays until `phase`, answering and voting for everyone. */
  function playUntil(w: World, stop: (w: World) => boolean): void {
    for (let guard = 0; guard < 200 && !stop(w); guard++) {
      switch (w.state.phase) {
        case 'ANSWERING':
          for (const p of w.state.players) answer(w, p.id);
          break;
        case 'VOTING':
          voteAll(w);
          break;
        default:
          tick(w);
      }
    }
  }

  it('speaks 4 times a game: at the last reveal of each round, then at game over', () => {
    const w = newWorld(['a', 'b', 'c', 'd']);
    playToEnd(w);
    expect(spoken(w).map((f) => `${f.moment}:${f.round}:${f.roundKind}`)).toEqual([
      'ROUND_END:1:PAIRS',
      'ROUND_END:2:LIAR',
      'ROUND_END:3:FINAL',
      'GAME_OVER:3:FINAL',
    ]);
  });

  it('fires when the last reveal starts, with the round already fully scored', () => {
    const w = newWorld(['a', 'b', 'c', 'd']);
    playUntil(w, () => spoken(w).length > 0);
    const game = w.state.game!;
    expect(w.state.phase).toBe('MATCHUP_REVEAL');
    expect(game.matchupIndex).toBe(game.matchups.length - 1);

    const facts = spoken(w)[0]!;
    const byName = Object.fromEntries(facts.standings.map((s) => [s.name, s]));
    for (const p of w.state.players) {
      expect(byName[p.nickname]?.score).toBe(p.score);
      expect(byName[p.nickname]?.roundPoints).toBe(game.roundPoints[p.id] ?? 0);
    }
    tick(w); // → ROUND_RESULTS: same scores, and no second line
    expect(w.state.phase).toBe('ROUND_RESULTS');
    expect(spoken(w)).toHaveLength(1);
  });

  it('ranks best first and lets ties share a place', () => {
    const w = newWorld(['a', 'b', 'c']);
    playUntil(w, () => spoken(w).length > 0);
    const { standings } = spoken(w)[0]!;
    for (let i = 1; i < standings.length; i++) {
      expect(standings[i - 1]!.score).toBeGreaterThanOrEqual(standings[i]!.score);
    }
    for (const s of standings) {
      expect(s.rank).toBe(1 + standings.filter((o) => o.score > s.score).length);
    }
  });

  it('does not repeat when someone drops or rejoins during the last reveal', () => {
    const w = newWorld(['a', 'b', 'c']);
    playUntil(w, () => spoken(w).length > 0);
    disconnect(w, 'a');
    send(w, { type: 'PLAYER_REJOINED', playerId: 'a', tokenHash: 'a', socketId: 's-a2' });
    expect(spoken(w)).toHaveLength(1);
  });

  it('LIAR: counts who found the truth, and highlights the best fake, never the truth', () => {
    const w = newWorld(['a', 'b', 'c']);
    playUntil(w, () => spoken(w).length === 2);
    const facts = spoken(w)[1]!;
    expect(facts.roundKind).toBe('LIAR');
    const game = w.state.game!;
    const picks = game.matchups.reduce((n, m) => n + Object.keys(m.votes).length, 0);
    expect(facts.truthFound?.picks).toBe(picks);

    const truths = game.matchups.flatMap((m) =>
      m.answers.filter((a) => a.kind !== 'PLAYER').map((a) => a.text),
    );
    if (facts.highlight) expect(truths).not.toContain(facts.highlight.answer);
  });

  it('still speaks when a round had nothing to reveal (nobody answered)', () => {
    const w = newWorld(['a', 'b', 'c']);
    tick(w); // intro → answering
    tick(w); // answering ends with no answers
    playUntil(w, () => w.state.phase === 'ROUND_RESULTS');
    expect(spoken(w).map((f) => f.moment)).toEqual(['ROUND_END']);
    expect(spoken(w)[0]!.highlight).toBeNull();
  });

  it('tells the model only public things: no tokens, no socket ids', () => {
    const w = newWorld(['a', 'b', 'c']);
    playToEnd(w);
    const json = JSON.stringify(spoken(w));
    expect(json).not.toMatch(/tokenHash|socketId|"s-/);
  });
});
