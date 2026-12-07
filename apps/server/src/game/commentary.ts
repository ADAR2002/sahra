import type { DawnOutcome, MafiaRole, MafiaTeam, RoundKind } from '@sahra/shared';
import type { MafiaState, MatchupState, RoomEffect, RoomState } from './room.state.js';
import { roundConfig, ROUNDS } from './rules.js';

/**
 * What the AI host («الحكواتي») is told about the game: plain facts, already
 * public on the host screen. No token, no socket id, no unrevealed answer,
 * and in Mafia no living player's role.
 */
export type CommentaryFacts = PartyFacts | MafiaFacts;

export function isMafiaFacts(facts: CommentaryFacts): facts is MafiaFacts {
  return facts.moment.startsWith('MAFIA_');
}

/** «سهرة الضحك»: after each round and at the end. */
export interface PartyFacts {
  moment: 'ROUND_END' | 'GAME_OVER';
  /** The round just played (GAME_OVER: the last one). */
  round: number;
  totalRounds: number;
  roundKind: RoundKind;
  multiplier: number;
  /** Best first. Ties share a rank. */
  standings: { name: string; score: number; rank: number; roundPoints: number }[];
  /**
   * The round's crowd favourite: PAIRS/FINAL the answer with the most votes,
   * LIAR the fake that fooled the most players. Null if nobody got a vote.
   */
  highlight: { prompt: string; answer: string; by: string[]; votes: number } | null;
  /** LIAR only: how many picks found the real answer, out of all picks. */
  truthFound: { found: number; picks: number } | null;
}

/** «مافيا الحارة»: at each dawn, each verdict, and the end. */
export interface MafiaFacts {
  moment: 'MAFIA_DAWN' | 'MAFIA_VERDICT' | 'MAFIA_OVER';
  /** The night (dawn) or day (verdict) just played. */
  round: number;
  /** MAFIA_DAWN: what the night did. */
  outcome: DawnOutcome | null;
  /** Who just left the game (killed at dawn, voted out at the verdict), role now public. */
  out: { name: string; role: MafiaRole } | null;
  /** MAFIA_VERDICT: the open vote. `for` null = voted for nobody. */
  votes: { voter: string; for: string | null }[];
  /** Names of everyone still in the game. */
  alive: string[];
  /** Mafia still hidden among the living (public: how many were dealt, minus the revealed). */
  mafiaLeft: number;
  winner: MafiaTeam | null;
  /** MAFIA_OVER only: who the mafia were. */
  mafia: string[];
}

/**
 * Should the host speak after this change? Pure, so it runs inside the reducer
 * and fires exactly once per moment (the stored state moves on right after):
 *
 * - ROUND_END as soon as the round's LAST reveal starts. Every point is known
 *   by then, and the model gets the reveal's seconds to write before the
 *   results screen shows its words.
 * - GAME_OVER when the game ends.
 */
export function commentaryEffects(before: RoomState, after: RoomState): RoomEffect[] {
  if (after.mafia) return mafiaCommentaryEffects(before, after, after.mafia);
  const game = after.game;
  if (!game) return [];

  if (after.phase === 'GAME_OVER') {
    return before.phase === 'GAME_OVER' ? [] : [commentary(after, 'GAME_OVER')];
  }

  const isLastReveal =
    after.phase === 'MATCHUP_REVEAL' && game.matchupIndex === game.matchups.length - 1;
  const sameStep =
    before.phase === after.phase &&
    before.game?.round === game.round &&
    before.game.matchupIndex === game.matchupIndex;
  if (isLastReveal && !sameStep) return [commentary(after, 'ROUND_END')];

  // A round with nothing to reveal (nobody answered) skips straight to results.
  if (
    after.phase === 'ROUND_RESULTS' &&
    before.phase !== 'ROUND_RESULTS' &&
    before.phase !== 'MATCHUP_REVEAL'
  ) {
    return [commentary(after, 'ROUND_END')];
  }
  return [];
}

function commentary(state: RoomState, moment: PartyFacts['moment']): RoomEffect {
  return { type: 'COMMENTARY', facts: commentaryFacts(state, moment) };
}

export function commentaryFacts(state: RoomState, moment: PartyFacts['moment']): PartyFacts {
  const game = state.game;
  if (!game) throw new Error('commentaryFacts needs a game');
  const { kind, multiplier } = roundConfig(game.round);
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.nickname ?? '؟';

  const sorted = [...state.players].sort((a, b) => b.score - a.score);
  const standings = sorted.map((p) => ({
    name: p.nickname,
    score: p.score,
    // Rank = 1 + how many scored strictly more, so ties share a place.
    rank: 1 + sorted.filter((q) => q.score > p.score).length,
    roundPoints: game.roundPoints[p.id] ?? 0,
  }));

  const revealed = game.matchups.filter((m) => m.result !== null);
  let highlight: PartyFacts['highlight'] = null;
  for (const matchup of revealed) {
    for (const answer of matchup.answers) {
      if (answer.kind !== 'PLAYER' || answer.text === null) continue;
      const votes = votesFor(matchup, answer.id);
      if (votes > 0 && votes > (highlight?.votes ?? 0)) {
        highlight = {
          prompt: matchup.prompt,
          answer: answer.text,
          by: answer.authorIds.map(nameOf),
          votes,
        };
      }
    }
  }

  let truthFound: PartyFacts['truthFound'] = null;
  if (kind === 'LIAR') {
    truthFound = { found: 0, picks: 0 };
    for (const matchup of revealed) {
      const truth = matchup.answers.find((a) => a.kind === 'TRUTH');
      truthFound.picks += Object.keys(matchup.votes).length;
      if (truth) truthFound.found += votesFor(matchup, truth.id);
    }
  }

  return {
    moment,
    round: game.round,
    totalRounds: ROUNDS.length,
    roundKind: kind,
    multiplier,
    standings,
    highlight,
    truthFound,
  };
}

function votesFor(matchup: MatchupState, answerId: string): number {
  return Object.values(matchup.votes).filter((id) => id === answerId).length;
}

// ── Mafia ──────────────────────────────────────────────────────────────────

/** The narrator speaks once as each dawn breaks, once per verdict, and at the end. */
function mafiaCommentaryEffects(before: RoomState, after: RoomState, m: MafiaState): RoomEffect[] {
  if (before.phase === after.phase) return [];
  const moment: MafiaFacts['moment'] | null =
    after.phase === 'MAFIA_DAWN'
      ? 'MAFIA_DAWN'
      : after.phase === 'MAFIA_VERDICT'
        ? 'MAFIA_VERDICT'
        : after.phase === 'GAME_OVER'
          ? 'MAFIA_OVER'
          : null;
  return moment ? [{ type: 'COMMENTARY', facts: mafiaFacts(after, m, moment) }] : [];
}

export function mafiaFacts(
  state: RoomState,
  m: MafiaState,
  moment: MafiaFacts['moment'],
): MafiaFacts {
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.nickname ?? '؟';
  const roleOut = (id: string | null) =>
    id ? { name: nameOf(id), role: m.roles[id] ?? 'VILLAGER' } : null;
  const dealtMafia = Object.values(m.roles).filter((r) => r === 'MAFIA').length;
  const deadMafia = Object.keys(m.roles).filter(
    (id) => m.roles[id] === 'MAFIA' && !m.aliveIds.includes(id),
  ).length;

  return {
    moment,
    round: m.night,
    outcome: moment === 'MAFIA_DAWN' ? (m.dawn?.outcome ?? null) : null,
    out:
      moment === 'MAFIA_DAWN'
        ? roleOut(m.dawn?.killedId ?? null)
        : moment === 'MAFIA_VERDICT'
          ? roleOut(m.verdict?.outId ?? null)
          : null,
    votes:
      moment === 'MAFIA_VERDICT' && m.verdict
        ? Object.entries(m.verdict.votes).map(([voter, target]) => ({
            voter: nameOf(voter),
            for: target === 'nobody' ? null : nameOf(target),
          }))
        : [],
    alive: m.aliveIds.map(nameOf),
    mafiaLeft: dealtMafia - deadMafia,
    winner: m.winner,
    // Only once the game is over: until then, who the mafia are is THE secret.
    mafia:
      moment === 'MAFIA_OVER'
        ? Object.keys(m.roles)
            .filter((id) => m.roles[id] === 'MAFIA')
            .map(nameOf)
        : [],
  };
}
