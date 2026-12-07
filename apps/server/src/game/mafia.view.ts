import {
  type MafiaMeView,
  type MafiaRole,
  type MafiaView,
  NIGHT_ACTION,
  mafiaRoleCounts,
} from '@sahra/shared';
import { nightTargets, voteTargets } from './mafia.js';
import type { MafiaState, RoomState } from './room.state.js';

/**
 * What EVERYONE sees (host screen and every phone). The whole point of the
 * game is secrets, so this whitelists: roles only of the dead (everyone's once
 * the game is over), who has voted but not for whom, no night picks at all.
 */
export function toMafiaView(state: RoomState, m: MafiaState): MafiaView {
  const over = state.phase === 'GAME_OVER';
  const revealedRoles: Record<string, MafiaRole> = {};
  for (const [id, role] of Object.entries(m.roles)) {
    if (over || !m.aliveIds.includes(id)) revealedRoles[id] = role;
  }
  return {
    night: m.night,
    aliveIds: [...m.aliveIds],
    revealedRoles,
    roleCounts: mafiaRoleCounts(Object.keys(m.roles).length),
    readyIds: [...m.readyIds],
    dawn: m.dawn ? { ...m.dawn } : null,
    votedIds: state.phase === 'MAFIA_VOTE' ? Object.keys(m.votes) : [],
    verdict: m.verdict ? { outId: m.verdict.outId, votes: { ...m.verdict.votes } } : null,
    winner: m.winner,
  };
}

/** One player's secrets: sent to their socket only. */
export function toMafiaMeView(
  state: RoomState,
  m: MafiaState,
  playerId: string,
): MafiaMeView | null {
  const role = m.roles[playerId];
  if (!role) return null;
  const alive = m.aliveIds.includes(playerId);
  const partnerIds =
    role === 'MAFIA'
      ? Object.keys(m.roles).filter((id) => id !== playerId && m.roles[id] === 'MAFIA')
      : [];

  return {
    role,
    alive,
    partnerIds,
    ready: m.readyIds.includes(playerId),
    night:
      state.phase === 'MAFIA_NIGHT' && alive
        ? {
            action: NIGHT_ACTION[role],
            targetIds: nightTargets(m, playerId),
            myPick: m.picks[playerId] ?? null,
            partnerPicks: Object.fromEntries(
              partnerIds.flatMap((id) => {
                const pick = m.picks[id];
                return pick !== undefined && m.aliveIds.includes(id) ? [[id, pick]] : [];
              }),
            ),
          }
        : null,
    checks: role === 'DETECTIVE' ? m.checks.map((c) => ({ ...c })) : [],
    vote:
      state.phase === 'MAFIA_VOTE' && alive
        ? { targetIds: voteTargets(m, playerId), myVote: m.votes[playerId] ?? null }
        : null,
  };
}
