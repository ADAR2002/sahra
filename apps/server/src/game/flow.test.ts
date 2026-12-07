import { describe, expect, it } from 'vitest';
import { startEvent } from '../../test/game-fixtures.js';
import { createRoom, reduce, type ReduceResult } from './room.reducer.js';
import type { RoomEvent, RoomState } from './room.state.js';
import { toMeView, toRoomView } from './room.view.js';
import { DEFAULT_TIMINGS as T } from './timings.js';

// ── harness ────────────────────────────────────────────────────────────────
// A tiny "game driver": the clock only moves when a deadline fires, exactly
// like the real server, but with no timers, sockets or Redis.

const START = 1_000;
const HOST = { role: 'host' } as const;

interface World {
  state: RoomState;
  now: number;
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
  const world = { state, now: START };
  send(world, startEvent(HOST, seed));
  return world;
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
    const pick = m.answers.find((a) => a.text !== null && a.authorId !== voter)!;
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

    const withD = w.state.game!.matchups.filter((m) => m.answers.some((a) => a.authorId === 'd'));
    expect(withD).toHaveLength(2);
    for (const m of withD) expect(m.answers.find((a) => a.authorId === 'd')!.text).toBeNull();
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
    const [author] = m.answers.map((a) => a.authorId);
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
    const own = matchup(w).answers.find((a) => a.authorId === 'a')!;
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
    const author = m.answers[0]!.authorId;
    expect(toMeView(w.state, author).voting).toMatchObject({ canVote: false });
    expect(toMeView(w.state, m.voterIds[0]!).voting).toMatchObject({
      canVote: true,
      myVote: null,
    });
  });
});
