import type { CommentaryMoment, RoundKind } from '@sahra/shared';
import type { MatchupState, RoomEffect, RoomState } from './room.state.js';
import { roundConfig, ROUNDS } from './rules.js';

/**
 * What the AI host («الحكواتي») is told about the game: plain facts, already
 * public on the host screen. No token, no socket id, no unrevealed answer.
 */
export interface CommentaryFacts {
  moment: CommentaryMoment;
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

function commentary(state: RoomState, moment: CommentaryMoment): RoomEffect {
  return { type: 'COMMENTARY', facts: commentaryFacts(state, moment) };
}

export function commentaryFacts(state: RoomState, moment: CommentaryMoment): CommentaryFacts {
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
  let highlight: CommentaryFacts['highlight'] = null;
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

  let truthFound: CommentaryFacts['truthFound'] = null;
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
