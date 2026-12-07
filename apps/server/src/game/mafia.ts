import {
  MAFIA_MIN_PLAYERS,
  MAFIA_NOBODY,
  type MafiaRole,
  type MafiaTeam,
  mafiaRoleCounts,
} from '@sahra/shared';
import { everyConnectedDone, type FlowResult, isConnected, isHostOrVip } from './flow.js';
import { gameError, type GameErrorCode } from './room.errors.js';
import type { MafiaState, RoomContext, RoomEvent, RoomState } from './room.state.js';
import { Rng } from './random.js';
import { DEFAULT_TIMINGS, type Timings } from './timings.js';

/**
 * «مافيا الحارة», step by step. Same rules as flow.ts: pure, and it MUTATES the
 * draft it is given (the reducer hands in a private structuredClone).
 *
 *   MAFIA_ROLES → MAFIA_NIGHT → MAFIA_DAWN → MAFIA_DISCUSSION → MAFIA_VOTE
 *               → MAFIA_VERDICT → next night …   GAME_OVER as soon as a side wins
 */

export type MafiaEvent = Extract<
  RoomEvent,
  {
    type:
      | 'MAFIA_STARTED'
      | 'MAFIA_READY'
      | 'MAFIA_NIGHT_PICK'
      | 'MAFIA_VOTE_CAST'
      | 'MAFIA_DISCUSSION_SKIPPED'
      | 'DEADLINE_REACHED';
  }
>;

const CHANGED: FlowResult = { ok: true, changed: true };
const UNCHANGED: FlowResult = { ok: true, changed: false };
const fail = (code: GameErrorCode, message: string): FlowResult => ({
  ok: false,
  error: gameError(code, message),
});

interface Step {
  now: number;
  t: Timings;
}

export function applyMafiaEvent(draft: RoomState, event: MafiaEvent, ctx: RoomContext): FlowResult {
  const step: Step = { now: ctx.now, t: ctx.timings ?? DEFAULT_TIMINGS };

  if (event.type === 'MAFIA_STARTED') {
    if (!isHostOrVip(draft, event.actor)) {
      return fail('NOT_ALLOWED', 'Only the host or VIP can start');
    }
    if (draft.phase !== 'LOBBY') return fail('GAME_ALREADY_STARTED', 'Game already started');
    if (draft.mode !== 'MAFIA') return fail('NOT_ALLOWED', 'This room plays the party game');
    if (draft.players.filter(isConnected).length < MAFIA_MIN_PLAYERS) {
      return fail('NOT_ENOUGH_PLAYERS', `Need at least ${MAFIA_MIN_PLAYERS} connected players`);
    }
    for (const p of draft.players) p.score = 0;
    draft.game = null;
    draft.mafia = {
      night: 0,
      roles: dealRoles(
        draft.players.map((p) => p.id),
        new Rng(event.seed),
      ),
      aliveIds: draft.players.map((p) => p.id),
      readyIds: [],
      picks: {},
      lastSavedId: null,
      checks: [],
      dawn: null,
      votes: {},
      verdict: null,
      winner: null,
    };
    draft.phase = 'MAFIA_ROLES';
    draft.deadline = step.now + step.t.mafiaRolesMs;
    return CHANGED;
  }

  const m = draft.mafia;
  if (!m) return fail('WRONG_PHASE', 'No Mafia game in progress');

  switch (event.type) {
    case 'MAFIA_READY': {
      if (draft.phase !== 'MAFIA_ROLES') return fail('WRONG_PHASE', 'Not looking at roles now');
      if (!m.roles[event.playerId]) return fail('NOT_IN_ROOM', 'Not in this game');
      if (m.readyIds.includes(event.playerId)) return UNCHANGED;
      m.readyIds.push(event.playerId);
      maybeFinishRoles(draft, m, step);
      return CHANGED;
    }

    case 'MAFIA_NIGHT_PICK': {
      if (draft.phase !== 'MAFIA_NIGHT') return fail('WRONG_PHASE', 'Not night now');
      const role = m.roles[event.playerId];
      if (!role || !m.aliveIds.includes(event.playerId)) {
        return fail('NOT_ALLOWED', 'Only the living act at night');
      }
      if (!nightTargets(m, event.playerId).includes(event.targetId)) {
        return fail('NOT_ALLOWED', 'You cannot pick that player');
      }
      // The mafia may change their pick until they agree; everyone else picks once.
      if (role !== 'MAFIA' && m.picks[event.playerId] !== undefined) {
        return fail('ALREADY_SUBMITTED', 'Already picked tonight');
      }
      if (m.picks[event.playerId] === event.targetId) return UNCHANGED;
      m.picks[event.playerId] = event.targetId;
      if (role === 'DETECTIVE') {
        m.checks.push({ targetId: event.targetId, isMafia: m.roles[event.targetId] === 'MAFIA' });
      }
      maybeFinishNight(draft, m, step);
      return CHANGED;
    }

    case 'MAFIA_DISCUSSION_SKIPPED': {
      if (!isHostOrVip(draft, event.actor)) {
        return fail('NOT_ALLOWED', 'Only the host or VIP can end the talk');
      }
      if (draft.phase !== 'MAFIA_DISCUSSION') return fail('WRONG_PHASE', 'Not discussing now');
      startVote(draft, m, step);
      return CHANGED;
    }

    case 'MAFIA_VOTE_CAST': {
      if (draft.phase !== 'MAFIA_VOTE') return fail('WRONG_PHASE', 'Not voting now');
      if (!m.aliveIds.includes(event.playerId)) return fail('NOT_ALLOWED', 'Only the living vote');
      if (!voteTargets(m, event.playerId).includes(event.targetId)) {
        return fail('NOT_ALLOWED', 'You cannot vote for that player');
      }
      if (m.votes[event.playerId] !== undefined) return fail('ALREADY_SUBMITTED', 'Already voted');
      m.votes[event.playerId] = event.targetId;
      maybeFinishVote(draft, m, step);
      return CHANGED;
    }

    case 'DEADLINE_REACHED':
      // Only the CURRENT deadline counts (see flow.ts).
      if (draft.deadline === null || draft.deadline !== event.deadline) return UNCHANGED;
      switch (draft.phase) {
        case 'MAFIA_ROLES':
          startNight(draft, m, 1, step);
          return CHANGED;
        case 'MAFIA_NIGHT':
          endNight(draft, m, step);
          return CHANGED;
        case 'MAFIA_DAWN':
          if (!endIfWon(draft, m)) startDiscussion(draft, step);
          return CHANGED;
        case 'MAFIA_DISCUSSION':
          startVote(draft, m, step);
          return CHANGED;
        case 'MAFIA_VOTE':
          endVote(draft, m, step);
          return CHANGED;
        case 'MAFIA_VERDICT':
          if (!endIfWon(draft, m)) startNight(draft, m, m.night + 1, step);
          return CHANGED;
        default:
          return UNCHANGED;
      }
  }
}

/** Someone's connection changed: the phase may have been waiting only for them. */
export function settleMafia(draft: RoomState, ctx: RoomContext): boolean {
  const m = draft.mafia;
  if (!m) return false;
  const step: Step = { now: ctx.now, t: ctx.timings ?? DEFAULT_TIMINGS };
  const before = draft.phase;
  if (draft.phase === 'MAFIA_ROLES') maybeFinishRoles(draft, m, step);
  else if (draft.phase === 'MAFIA_NIGHT') maybeFinishNight(draft, m, step);
  else if (draft.phase === 'MAFIA_VOTE') maybeFinishVote(draft, m, step);
  return draft.phase !== before;
}

// ── rules ──────────────────────────────────────────────────────────────────

/** Shuffles the seats, then deals the roles in a fixed order. */
export function dealRoles(playerIds: readonly string[], rng: Rng): Record<string, MafiaRole> {
  const counts = mafiaRoleCounts(playerIds.length);
  const deck: MafiaRole[] = (Object.keys(counts) as MafiaRole[]).flatMap((role) =>
    Array.from({ length: counts[role] }, () => role),
  );
  const seats = rng.shuffle(playerIds);
  return Object.fromEntries(seats.map((id, i) => [id, deck[i] ?? 'VILLAGER']));
}

/** Who `playerId` may pick tonight. */
export function nightTargets(m: MafiaState, playerId: string): string[] {
  const others = m.aliveIds.filter((id) => id !== playerId);
  switch (m.roles[playerId]) {
    case 'MAFIA':
      return m.aliveIds.filter((id) => m.roles[id] !== 'MAFIA');
    case 'DOCTOR':
      // May protect themselves, never the same player two nights running.
      return m.aliveIds.filter((id) => id !== m.lastSavedId);
    case 'DETECTIVE': {
      const asked = new Set(m.checks.map((c) => c.targetId));
      const fresh = others.filter((id) => !asked.has(id));
      return fresh.length > 0 ? fresh : others;
    }
    default:
      return others;
  }
}

/** Day vote: any other living player, or nobody. */
export function voteTargets(m: MafiaState, playerId: string): string[] {
  return [...m.aliveIds.filter((id) => id !== playerId), MAFIA_NOBODY];
}

/** The town wins when no mafia is left; the mafia once it is as many as everyone else. */
export function winnerOf(m: MafiaState): MafiaTeam | null {
  const mafia = m.aliveIds.filter((id) => m.roles[id] === 'MAFIA').length;
  if (mafia === 0) return 'TOWN';
  return mafia >= m.aliveIds.length - mafia ? 'MAFIA' : null;
}

/** The single most-picked target, or null on a tie (or no picks). */
export function topPick(picks: readonly string[]): string | null {
  const tally = new Map<string, number>();
  for (const pick of picks) tally.set(pick, (tally.get(pick) ?? 0) + 1);
  let best: string | null = null;
  let bestCount = 0;
  let tied = false;
  for (const [pick, count] of tally) {
    if (count > bestCount) [best, bestCount, tied] = [pick, count, false];
    else if (count === bestCount) tied = true;
  }
  return tied ? null : best;
}

// ── steps ──────────────────────────────────────────────────────────────────

function maybeFinishRoles(s: RoomState, m: MafiaState, step: Step): void {
  if (everyConnectedDone(s, Object.keys(m.roles), (id) => m.readyIds.includes(id))) {
    startNight(s, m, 1, step);
  }
}

function startNight(s: RoomState, m: MafiaState, night: number, step: Step): void {
  m.night = night;
  m.picks = {};
  m.dawn = null;
  m.verdict = null;
  s.phase = 'MAFIA_NIGHT';
  s.deadline = step.now + step.t.mafiaNightMs;
  maybeFinishNight(s, m, step); // e.g. everyone left is offline
}

/** Everyone picked, and the (connected) mafia agree on one victim. */
function maybeFinishNight(s: RoomState, m: MafiaState, step: Step): void {
  const connected = new Set(s.players.filter(isConnected).map((p) => p.id));
  const mafiaPicks = m.aliveIds
    .filter((id) => m.roles[id] === 'MAFIA' && connected.has(id))
    .map((id) => m.picks[id]);
  const mafiaAgree = mafiaPicks.every((pick) => pick !== undefined && pick === mafiaPicks[0]);
  const othersDone = everyConnectedDone(
    s,
    m.aliveIds.filter((id) => m.roles[id] !== 'MAFIA'),
    (id) => m.picks[id] !== undefined,
  );
  if (mafiaAgree && othersDone && connected.size > 0) endNight(s, m, step);
}

function endNight(s: RoomState, m: MafiaState, step: Step): void {
  const target = topPick(
    m.aliveIds.filter((id) => m.roles[id] === 'MAFIA').flatMap((id) => m.picks[id] ?? []),
  );
  const doctorId = m.aliveIds.find((id) => m.roles[id] === 'DOCTOR');
  const savedId = doctorId ? (m.picks[doctorId] ?? null) : null;

  if (target === null) {
    m.dawn = { outcome: 'NO_KILL', killedId: null };
  } else if (target === savedId) {
    m.dawn = { outcome: 'SAVED', killedId: null };
  } else {
    m.dawn = { outcome: 'KILLED', killedId: target };
    m.aliveIds = m.aliveIds.filter((id) => id !== target);
  }
  m.lastSavedId = savedId;
  s.phase = 'MAFIA_DAWN';
  s.deadline = step.now + step.t.mafiaDawnMs;
}

function startDiscussion(s: RoomState, step: Step): void {
  s.phase = 'MAFIA_DISCUSSION';
  s.deadline = step.now + step.t.mafiaDiscussionMs;
}

function startVote(s: RoomState, m: MafiaState, step: Step): void {
  m.votes = {};
  s.phase = 'MAFIA_VOTE';
  s.deadline = step.now + step.t.mafiaVoteMs;
  maybeFinishVote(s, m, step);
}

function maybeFinishVote(s: RoomState, m: MafiaState, step: Step): void {
  if (everyConnectedDone(s, m.aliveIds, (id) => m.votes[id] !== undefined)) endVote(s, m, step);
}

/** Most votes goes out; a tie, or "nobody" on top, sends nobody out. */
function endVote(s: RoomState, m: MafiaState, step: Step): void {
  const top = topPick(Object.values(m.votes));
  const outId = top === MAFIA_NOBODY ? null : top;
  if (outId) m.aliveIds = m.aliveIds.filter((id) => id !== outId);
  m.verdict = { outId, votes: { ...m.votes } };
  s.phase = 'MAFIA_VERDICT';
  s.deadline = step.now + step.t.mafiaVerdictMs;
}

function endIfWon(s: RoomState, m: MafiaState): boolean {
  const winner = winnerOf(m);
  if (!winner) return false;
  m.winner = winner;
  s.phase = 'GAME_OVER';
  s.deadline = null;
  return true;
}
