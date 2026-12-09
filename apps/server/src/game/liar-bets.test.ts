import type { GameMode } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { TEST_PACK, TEST_TRIVIA } from '../../test/game-fixtures.js';
import { createRoom, reduce, type ReduceResult } from './room.reducer.js';
import type { RoomEvent, RoomState } from './room.state.js';
import { toMeView, toRoomView } from './room.view.js';
import { DEFAULT_TIMINGS as T } from './timings.js';

// «مين الكذّاب؟»: in the game's last question, voters may bet on finding the truth.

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

function started(mode: GameMode = 'LIAR'): World {
  const w: World = {
    state: createRoom({ code: 'BCDF', hostTokenHash: 'h', hostSocketId: 'host' }, { now: 1_000 }),
    now: 1_000,
  };
  for (const id of ['a', 'b', 'c']) {
    send(w, {
      type: 'PLAYER_JOINED',
      playerId: id,
      nickname: id,
      tokenHash: id,
      socketId: `s-${id}`,
    });
  }
  send(w, { type: 'MODE_SELECTED', actor: HOST, mode });
  send(w, { type: 'GAME_STARTED', actor: HOST, seed: 3, pack: TEST_PACK, trivia: TEST_TRIVIA });
  return w;
}

const matchup = (w: World) => w.state.game!.matchups[w.state.game!.matchupIndex]!;
const truthId = (w: World) => matchup(w).answers.find((a) => a.kind === 'TRUTH')!.id;
const lieOf = (w: World, id: string) =>
  matchup(w).answers.find((a) => a.authorIds.includes(id))!.id;
const vote = (playerId: string, answerId: string, bet?: number): RoomEvent => ({
  type: 'VOTE_CAST',
  playerId,
  answerId,
  ...(bet ? { bet } : {}),
});

/**
 * Plays (everyone writes a lie, nobody votes) until the last question's voting.
 * Records whether each matchup on the way took bets.
 */
function toLastQuestion(w: World): boolean[] {
  const betting: boolean[] = [];
  for (let guard = 0; guard < 200; guard++) {
    const game = w.state.game!;
    if (w.state.phase === 'ANSWERING') {
      for (const p of game.prompts) {
        for (const id of p.authorIds) {
          send(w, {
            type: 'ANSWER_SUBMITTED',
            playerId: id,
            promptId: p.id,
            text: `${id} lie ${p.id}`,
          });
        }
      }
      continue;
    }
    if (w.state.phase === 'VOTING') {
      betting.push(toRoomView(w.state, w.now).game!.matchup!.betting);
      if (game.round === game.rounds.length) return betting;
    }
    tick(w);
  }
  throw new Error('never reached the last question');
}

describe('betting on the last «مين الكذّاب؟» question', () => {
  it('only the last question takes bets, with a little extra time', () => {
    const w = started();
    const betting = toLastQuestion(w);
    expect(betting).toEqual([false, false, false, false, false, false, true]);
    expect(w.state.deadline! - w.now).toBe(T.votingMs + T.betVotingExtraMs);
  });

  it('a found the truth: wins the bet. b was fooled: loses it. Bets hidden until the reveal', () => {
    const w = started();
    toLastQuestion(w);
    for (const p of w.state.players) p.score = 700;

    send(w, vote('a', truthId(w), 600));
    send(w, vote('b', lieOf(w, 'c'), 300));
    expect(toMeView(w.state, 'a').voting!.myBet).toBe(600);
    expect(toRoomView(w.state, w.now).game!.matchup!.result).toBeNull();
    send(w, vote('c', truthId(w))); // no bet: everyone has voted, so it's revealed

    expect(w.state.phase).toBe('MATCHUP_REVEAL');
    expect(w.state.deadline! - w.now).toBe(T.liarRevealMs + T.betRevealExtraMs);
    expect(toRoomView(w.state, w.now).game!.matchup!.result!.bets).toEqual({ a: 600, b: -300 });
    const score = Object.fromEntries(w.state.players.map((p) => [p.id, p.score]));
    // a: 700 + truth 200×3 + bet 600. b: 700 - 300. c: 700 + truth 600 + fooled b 100×3.
    expect(score).toEqual({ a: 1_900, b: 400, c: 1_600 });
    expect(w.state.game!.roundPoints.b).toBe(-300);
  });

  it('refuses bets above your score, amounts not on offer, and bets on other questions', () => {
    const early = started();
    for (let guard = 0; early.state.phase !== 'VOTING'; guard++) {
      if (early.state.phase === 'ANSWERING') {
        for (const p of early.state.game!.prompts) {
          for (const id of p.authorIds) {
            send(early, {
              type: 'ANSWER_SUBMITTED',
              playerId: id,
              promptId: p.id,
              text: `${id} ${p.id}`,
            });
          }
        }
      } else tick(early);
    }
    early.state.players.forEach((p) => (p.score = 5_000));
    expect(attempt(early, vote('a', truthId(early), 300))).toBe('NOT_ALLOWED');

    const w = started();
    toLastQuestion(w);
    for (const p of w.state.players) p.score = 700;
    expect(attempt(w, vote('a', truthId(w), 1_000))).toBe('NOT_ALLOWED');
    expect(attempt(w, vote('a', truthId(w), 500))).toBe('NOT_ALLOWED');
    expect(attempt(w, vote('a', truthId(w), 600))).toBe(null);
  });

  it('no bets in the party game’s trivia round', () => {
    const w = started('PARTY');
    for (let guard = 0; guard < 200 && w.state.phase !== 'GAME_OVER'; guard++) {
      if (w.state.phase === 'VOTING') {
        expect(toRoomView(w.state, w.now).game!.matchup!.betting).toBe(false);
      }
      tick(w);
    }
    expect(w.state.phase).toBe('GAME_OVER');
  });
});
