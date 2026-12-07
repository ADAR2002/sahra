import { MAFIA_NOBODY, type MafiaRole } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { startEvent } from '../../test/game-fixtures.js';
import type { MafiaFacts } from './commentary.js';
import { dealRoles, topPick, winnerOf } from './mafia.js';
import { Rng } from './random.js';
import { createRoom, reduce, type ReduceResult } from './room.reducer.js';
import type { MafiaState, RoomEffect, RoomEvent, RoomState } from './room.state.js';
import { toMeView, toRoomView } from './room.view.js';

// ── harness (same idea as flow.test.ts: the clock moves only when a deadline fires) ──

const START = 1_000;
const HOST = { role: 'host' } as const;
const NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

interface World {
  state: RoomState;
  now: number;
  effects: RoomEffect[];
}

function lobby(count: number): World {
  let state = createRoom(
    { code: 'BCDF', hostTokenHash: 'h', hostSocketId: 'host' },
    { now: START },
  );
  for (const id of NAMES.slice(0, count)) {
    state = ok(
      reduce(
        state,
        { type: 'PLAYER_JOINED', playerId: id, nickname: id, tokenHash: id, socketId: `s-${id}` },
        { now: START },
      ),
    ).state;
  }
  return { state, now: START, effects: [] };
}

/** A room in Mafia mode, roles dealt, everyone has looked: night 1. */
function night1(count: number, seed = 7): World {
  const w = lobby(count);
  send(w, { type: 'MODE_SELECTED', actor: HOST, mode: 'MAFIA' });
  send(w, { type: 'MAFIA_STARTED', actor: HOST, seed });
  for (const id of ids(w)) send(w, { type: 'MAFIA_READY', playerId: id });
  expect(w.state.phase).toBe('MAFIA_NIGHT');
  return w;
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
  return null;
}

function fire(w: World): void {
  const deadline = w.state.deadline;
  if (deadline === null) throw new Error(`no deadline in ${w.state.phase}`);
  w.now = deadline;
  send(w, { type: 'DEADLINE_REACHED', deadline });
}

const mafia = (w: World): MafiaState => w.state.mafia!;
const ids = (w: World) => w.state.players.map((p) => p.id);
const withRole = (w: World, role: MafiaRole) =>
  Object.keys(mafia(w).roles).filter((id) => mafia(w).roles[id] === role);
const one = (w: World, role: MafiaRole) => withRole(w, role)[0]!;
const villagers = (w: World) => withRole(w, 'VILLAGER');

const pick = (w: World, playerId: string, targetId: string) =>
  send(w, { type: 'MAFIA_NIGHT_PICK', playerId, targetId });
const vote = (w: World, playerId: string, targetId: string) =>
  send(w, { type: 'MAFIA_VOTE_CAST', playerId, targetId });

/** Every living non-mafia player who hasn't picked yet makes a harmless pick. */
function restPick(w: World, avoid: string[] = []): void {
  for (const id of mafia(w).aliveIds) {
    const role = mafia(w).roles[id];
    if (role === 'MAFIA' || mafia(w).picks[id] !== undefined) continue;
    const me = toMeView(w.state, id).mafia!.night!;
    const target = me.targetIds.find((t) => !avoid.includes(t)) ?? me.targetIds[0]!;
    pick(w, id, target);
  }
}

/** Night → dawn → (skip talk) → vote, where everyone votes `outId`. */
function dayVotesOut(w: World, outId: string): void {
  if (w.state.phase === 'MAFIA_DAWN') fire(w);
  send(w, { type: 'MAFIA_DISCUSSION_SKIPPED', actor: HOST });
  for (const id of mafia(w).aliveIds) vote(w, id, id === outId ? MAFIA_NOBODY : outId);
}

// ── tests ──────────────────────────────────────────────────────────────────

describe('Mafia: lobby and start', () => {
  it('the host or VIP picks the game, in the lobby only', () => {
    const w = lobby(5);
    expect(
      attempt(w, {
        type: 'MODE_SELECTED',
        actor: { role: 'player', playerId: 'b' },
        mode: 'MAFIA',
      }),
    ).toBe('NOT_ALLOWED');
    send(w, { type: 'MODE_SELECTED', actor: { role: 'player', playerId: 'a' }, mode: 'MAFIA' });
    expect(toRoomView(w.state, w.now).mode).toBe('MAFIA');
  });

  it('each mode starts only its own game', () => {
    const w = lobby(5);
    expect(attempt(w, { type: 'MAFIA_STARTED', actor: HOST, seed: 1 })).toBe('NOT_ALLOWED');
    send(w, { type: 'MODE_SELECTED', actor: HOST, mode: 'MAFIA' });
    expect(attempt(w, startEvent(HOST))).toBe('NOT_ALLOWED');
  });

  it('needs 5 connected players', () => {
    const w = lobby(4);
    send(w, { type: 'MODE_SELECTED', actor: HOST, mode: 'MAFIA' });
    expect(attempt(w, { type: 'MAFIA_STARTED', actor: HOST, seed: 1 })).toBe('NOT_ENOUGH_PLAYERS');
  });

  it('deals 1 mafia to 5 players and 2 to 8, plus a doctor and a detective', () => {
    for (const [count, mafiaCount] of [
      [5, 1],
      [8, 2],
    ] as const) {
      const w = lobby(count);
      send(w, { type: 'MODE_SELECTED', actor: HOST, mode: 'MAFIA' });
      send(w, { type: 'MAFIA_STARTED', actor: HOST, seed: 3 });
      expect(w.state.phase).toBe('MAFIA_ROLES');
      expect(withRole(w, 'MAFIA')).toHaveLength(mafiaCount);
      expect(withRole(w, 'DOCTOR')).toHaveLength(1);
      expect(withRole(w, 'DETECTIVE')).toHaveLength(1);
      expect(Object.keys(mafia(w).roles)).toHaveLength(count);
    }
  });

  it('the seed decides who gets what (same seed, same deal)', () => {
    const players = NAMES.slice(0, 8);
    expect(dealRoles(players, new Rng(5))).toEqual(dealRoles(players, new Rng(5)));
    const deals = new Set(
      [1, 2, 3, 4, 5, 6].map((seed) => JSON.stringify(dealRoles(players, new Rng(seed)))),
    );
    expect(deals.size).toBeGreaterThan(1);
  });

  it('night falls once everyone has seen their role, or when time is up', () => {
    const w = lobby(5);
    send(w, { type: 'MODE_SELECTED', actor: HOST, mode: 'MAFIA' });
    send(w, { type: 'MAFIA_STARTED', actor: HOST, seed: 1 });
    send(w, { type: 'MAFIA_READY', playerId: 'a' });
    expect(toRoomView(w.state, w.now).mafia?.readyIds).toEqual(['a']);
    fire(w);
    expect(w.state.phase).toBe('MAFIA_NIGHT');
    expect(mafia(w).night).toBe(1);
  });
});

describe('Mafia: the night', () => {
  it('the mafia kills; the victim is out and their role is now public', () => {
    const w = night1(5);
    const victim = villagers(w)[0]!;
    pick(w, one(w, 'MAFIA'), victim);
    restPick(w, [victim]);
    expect(w.state.phase).toBe('MAFIA_DAWN');
    expect(mafia(w).dawn).toEqual({ outcome: 'KILLED', killedId: victim });
    const view = toRoomView(w.state, w.now).mafia!;
    expect(view.aliveIds).not.toContain(victim);
    expect(view.revealedRoles).toEqual({ [victim]: 'VILLAGER' });
  });

  it('the doctor saves the victim, but not the same player two nights running', () => {
    const w = night1(6);
    const victim = villagers(w)[0]!;
    const doctor = one(w, 'DOCTOR');
    pick(w, one(w, 'MAFIA'), victim);
    pick(w, doctor, victim);
    restPick(w, [victim]);
    expect(mafia(w).dawn).toEqual({ outcome: 'SAVED', killedId: null });
    expect(mafia(w).aliveIds).toContain(victim);

    // Day 1: nobody goes out. Night 2: the doctor can't pick the same one.
    dayVotesOut(w, MAFIA_NOBODY);
    fire(w);
    expect(w.state.phase).toBe('MAFIA_NIGHT');
    const doctorNight = toMeView(w.state, doctor).mafia!.night!;
    expect(doctorNight.action).toBe('SAVE');
    expect(doctorNight.targetIds).not.toContain(victim);
    expect(attempt(w, { type: 'MAFIA_NIGHT_PICK', playerId: doctor, targetId: victim })).toBe(
      'NOT_ALLOWED',
    );
  });

  it('two mafia must agree: night waits while they disagree, and a tie kills nobody', () => {
    const w = night1(8);
    const [m1, m2] = withRole(w, 'MAFIA') as [string, string];
    const [v1, v2] = villagers(w) as [string, string];
    pick(w, m1, v1);
    pick(w, m2, v2);
    restPick(w);
    expect(w.state.phase).toBe('MAFIA_NIGHT'); // still arguing
    // Each sees the other's pick, nobody else does.
    expect(toMeView(w.state, m1).mafia!.night!.partnerPicks).toEqual({ [m2]: v2 });
    expect(toMeView(w.state, v1).mafia!.night!.partnerPicks).toEqual({});

    fire(w);
    expect(mafia(w).dawn).toEqual({ outcome: 'NO_KILL', killedId: null });
  });

  it('a mafia player changing their mind to agree ends the night', () => {
    const w = night1(8);
    const [m1, m2] = withRole(w, 'MAFIA') as [string, string];
    const [v1, v2] = villagers(w) as [string, string];
    pick(w, m1, v1);
    pick(w, m2, v2);
    restPick(w, [v1, v2]);
    pick(w, m2, v1);
    expect(w.state.phase).toBe('MAFIA_DAWN');
    expect(mafia(w).dawn?.killedId).toBe(v1);
  });

  it('only the detective learns the answer', () => {
    const w = night1(5);
    const detective = one(w, 'DETECTIVE');
    const bad = one(w, 'MAFIA');
    pick(w, detective, bad);
    expect(toMeView(w.state, detective).mafia!.checks).toEqual([{ targetId: bad, isMafia: true }]);
    for (const id of ids(w).filter((id) => id !== detective)) {
      expect(toMeView(w.state, id).mafia!.checks).toEqual([]);
    }
  });

  it('rules: one pick for the town, no mafia-on-mafia, no picking yourself, the dead rest', () => {
    const w = night1(8);
    const [m1, m2] = withRole(w, 'MAFIA') as [string, string];
    const [v1, v2] = villagers(w) as [string, string];
    expect(attempt(w, { type: 'MAFIA_NIGHT_PICK', playerId: m1, targetId: m2 })).toBe(
      'NOT_ALLOWED',
    );
    expect(attempt(w, { type: 'MAFIA_NIGHT_PICK', playerId: v1, targetId: v1 })).toBe(
      'NOT_ALLOWED',
    );
    pick(w, v1, v2);
    expect(attempt(w, { type: 'MAFIA_NIGHT_PICK', playerId: v1, targetId: m1 })).toBe(
      'ALREADY_SUBMITTED',
    );

    pick(w, m1, v2);
    pick(w, m2, v2);
    restPick(w, [v2]);
    expect(mafia(w).dawn?.killedId).toBe(v2);
    dayVotesOut(w, MAFIA_NOBODY);
    fire(w);
    expect(toMeView(w.state, v2).mafia).toMatchObject({ alive: false, night: null });
    expect(attempt(w, { type: 'MAFIA_NIGHT_PICK', playerId: v2, targetId: v1 })).toBe(
      'NOT_ALLOWED',
    );
  });

  it('a player going offline does not hold up the night', () => {
    const w = night1(5);
    const victim = villagers(w)[0]!;
    const late = villagers(w)[1]!;
    pick(w, one(w, 'MAFIA'), victim);
    for (const id of mafia(w).aliveIds) {
      if (id === late || mafia(w).roles[id] === 'MAFIA') continue;
      const targets = toMeView(w.state, id).mafia!.night!.targetIds;
      pick(
        w,
        id,
        targets.find((t) => t !== victim)!,
      );
    }
    expect(w.state.phase).toBe('MAFIA_NIGHT');
    send(w, { type: 'SOCKET_DISCONNECTED', socketId: `s-${late}` });
    expect(w.state.phase).toBe('MAFIA_DAWN');
  });
});

describe('Mafia: the day', () => {
  it('votes are secret until the verdict, then open', () => {
    const w = night1(6);
    const victim = villagers(w)[0]!;
    pick(w, one(w, 'MAFIA'), victim);
    restPick(w, [victim]);
    fire(w); // dawn → discussion
    expect(w.state.phase).toBe('MAFIA_DISCUSSION');
    fire(w); // the talk runs out → vote
    expect(w.state.phase).toBe('MAFIA_VOTE');
    const [x, y] = mafia(w).aliveIds as [string, string];
    vote(w, x, y);
    const view = toRoomView(w.state, w.now).mafia!;
    expect(view.votedIds).toEqual([x]);
    expect(view.verdict).toBeNull();
    expect(JSON.stringify(toRoomView(w.state, w.now))).not.toContain(`"${x}":"${y}"`);
    expect(attempt(w, { type: 'MAFIA_VOTE_CAST', playerId: x, targetId: y })).toBe(
      'ALREADY_SUBMITTED',
    );
    expect(attempt(w, { type: 'MAFIA_VOTE_CAST', playerId: y, targetId: y })).toBe('NOT_ALLOWED');
    expect(attempt(w, { type: 'MAFIA_VOTE_CAST', playerId: victim, targetId: y })).toBe(
      'NOT_ALLOWED',
    );
  });

  it('most votes goes out; a tie or "nobody" on top sends nobody out', () => {
    const w = night1(6);
    const victim = villagers(w)[0]!;
    pick(w, one(w, 'MAFIA'), victim);
    restPick(w, [victim]);
    fire(w);
    send(w, { type: 'MAFIA_DISCUSSION_SKIPPED', actor: HOST });
    const [p1, p2, p3, p4, p5] = mafia(w).aliveIds as [string, string, string, string, string];
    vote(w, p1, p2);
    vote(w, p2, p1);
    vote(w, p3, p1);
    vote(w, p4, p2);
    vote(w, p5, MAFIA_NOBODY);
    expect(w.state.phase).toBe('MAFIA_VERDICT');
    expect(mafia(w).verdict?.outId).toBeNull(); // 2–2
    expect(toRoomView(w.state, w.now).mafia!.verdict!.votes[p1]).toBe(p2);

    expect(topPick(['x', 'nobody', 'nobody'])).toBe('nobody');
    expect(topPick(['x', 'x', 'y'])).toBe('x');
    expect(topPick([])).toBeNull();
  });

  it('only the host or VIP can cut the talk short', () => {
    const w = night1(5);
    const victim = villagers(w)[0]!;
    pick(w, one(w, 'MAFIA'), victim);
    restPick(w, [victim]);
    fire(w);
    const notVip = ids(w).find((id) => id !== w.state.vipId)!;
    expect(
      attempt(w, { type: 'MAFIA_DISCUSSION_SKIPPED', actor: { role: 'player', playerId: notVip } }),
    ).toBe('NOT_ALLOWED');
    send(w, {
      type: 'MAFIA_DISCUSSION_SKIPPED',
      actor: { role: 'player', playerId: w.state.vipId! },
    });
    expect(w.state.phase).toBe('MAFIA_VOTE');
  });
});

describe('Mafia: winning', () => {
  it('the town wins by voting out the last mafia; every role is revealed', () => {
    const w = night1(5);
    const bad = one(w, 'MAFIA');
    const victim = villagers(w)[0]!;
    pick(w, bad, victim);
    restPick(w, [victim]);
    dayVotesOut(w, bad);
    expect(w.state.phase).toBe('MAFIA_VERDICT');
    expect(mafia(w).verdict?.outId).toBe(bad);
    fire(w);
    expect(w.state.phase).toBe('GAME_OVER');
    const view = toRoomView(w.state, w.now).mafia!;
    expect(view.winner).toBe('TOWN');
    expect(Object.keys(view.revealedRoles).sort()).toEqual(ids(w).sort());
  });

  it('the mafia wins once it is as many as everyone else (checked at dawn)', () => {
    const w = night1(5);
    const bad = one(w, 'MAFIA');
    // Night 1 kills one, day 1 votes out a townsperson, night 2 kills another: 1 vs 1.
    const [t1, t2, t3] = mafia(w).aliveIds.filter((id) => id !== bad) as [string, string, string];
    pick(w, bad, t1);
    restPick(w, [t1]);
    dayVotesOut(w, t2);
    fire(w); // verdict → night 2
    pick(w, bad, t3);
    restPick(w, [t3]); // the doctor protects someone else
    expect(mafia(w).dawn?.outcome).toBe('KILLED');
    expect(winnerOf(mafia(w))).toBe('MAFIA');
    fire(w);
    expect(w.state.phase).toBe('GAME_OVER');
    expect(mafia(w).winner).toBe('MAFIA');
  });

  it('play again: back to the lobby, still in Mafia mode', () => {
    const w = night1(5);
    const bad = one(w, 'MAFIA');
    const victim = villagers(w)[0]!;
    pick(w, bad, victim);
    restPick(w, [victim]);
    dayVotesOut(w, bad);
    fire(w);
    send(w, { type: 'GAME_RESTARTED', actor: HOST });
    expect(w.state).toMatchObject({ phase: 'LOBBY', mode: 'MAFIA', mafia: null });
    expect(toMeView(w.state, 'a').mafia).toBeNull();
  });
});

describe('Mafia: the narrator', () => {
  it('speaks at each dawn, each verdict and the end, and only names the mafia at the end', () => {
    const w = night1(5);
    const bad = one(w, 'MAFIA');
    const victim = villagers(w)[0]!;
    pick(w, bad, victim);
    restPick(w, [victim]);
    dayVotesOut(w, bad);
    fire(w);
    const facts = w.effects.flatMap((e) => (e.type === 'COMMENTARY' ? [e.facts] : []));
    expect(facts.map((f) => f.moment)).toEqual(['MAFIA_DAWN', 'MAFIA_VERDICT', 'MAFIA_OVER']);
    const [dawn, verdict, end] = facts as [MafiaFacts, MafiaFacts, MafiaFacts];
    expect(dawn).toMatchObject({ outcome: 'KILLED', out: { name: victim, role: 'VILLAGER' } });
    expect(dawn.mafia).toEqual([]);
    expect(verdict).toMatchObject({ out: { name: bad, role: 'MAFIA' }, mafiaLeft: 0 });
    expect(verdict.votes).toHaveLength(4);
    expect(end).toMatchObject({ winner: 'TOWN', mafia: [bad] });
  });
});

describe('Mafia: secrets never leak', () => {
  it('no snapshot ever shows a living player’s role, over a whole game', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = night1(7, seed);
      const views: { phase: string; json: string; alive: string[] }[] = [];
      const snap = () =>
        views.push({
          phase: w.state.phase,
          json: JSON.stringify(toRoomView(w.state, w.now)),
          alive: [...mafia(w).aliveIds],
        });
      for (let guard = 0; guard < 40 && w.state.phase !== 'GAME_OVER'; guard++) {
        snap();
        if (w.state.phase === 'MAFIA_NIGHT') {
          const target = mafia(w).aliveIds.find((id) => mafia(w).roles[id] !== 'MAFIA')!;
          for (const id of withRole(w, 'MAFIA')) {
            if (mafia(w).aliveIds.includes(id)) pick(w, id, target);
          }
          restPick(w);
          snap();
        }
        fire(w);
      }
      expect(w.state.phase).toBe('GAME_OVER');
      for (const v of views) {
        const view = JSON.parse(v.json) as ReturnType<typeof toRoomView>;
        for (const id of Object.keys(view.mafia!.revealedRoles)) {
          expect(v.alive, `${v.phase}: ${id}'s role shown while alive`).not.toContain(id);
        }
        // Whitelisted shape: no night picks, no detective answers, no secret votes.
        expect(v.json).not.toMatch(/"picks"|"checks"|"roles"|"partner/);
      }
    }
  });
});
