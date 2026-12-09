import { LIAR_POINTS, POINTS } from './rules.js';

export interface ScoredAnswer {
  id: string;
  /** Null = not answered in time. */
  text: string | null;
}

export interface MatchupResult {
  /** By answer id. Only answers with text appear. */
  points: Record<string, number>;
  winnerAnswerId: string | null;
  sweep: boolean;
  /** Only one answer came in: it wins by default, nobody voted. */
  forfeit: boolean;
}

/**
 * Scores one prompt. `votes` maps voter id → answer id.
 *   - 100×m per vote
 *   - +100×m for the most votes, unless it's a tie or nobody voted
 *   - +250×m more if the winner took every vote (at least 2)
 *   - forfeit (one answer only): the win bonus, nothing else
 */
export function scoreMatchup(
  answers: readonly ScoredAnswer[],
  votes: Readonly<Record<string, string>>,
  multiplier: number,
): MatchupResult {
  const real = answers.filter((a) => a.text !== null);
  const points: Record<string, number> = {};

  if (real.length === 0) return { points, winnerAnswerId: null, sweep: false, forfeit: false };
  if (real.length === 1) {
    const only = real[0]!.id;
    points[only] = POINTS.WIN * multiplier;
    return { points, winnerAnswerId: only, sweep: false, forfeit: true };
  }

  const counts = new Map(real.map((a) => [a.id, 0]));
  for (const answerId of Object.values(votes)) {
    const count = counts.get(answerId);
    if (count !== undefined) counts.set(answerId, count + 1);
  }
  const totalVotes = [...counts.values()].reduce((sum, n) => sum + n, 0);
  for (const [id, count] of counts) points[id] = POINTS.VOTE * multiplier * count;

  const max = Math.max(...counts.values());
  const top = [...counts].filter(([, count]) => count === max).map(([id]) => id);
  if (max === 0 || top.length !== 1) {
    return { points, winnerAnswerId: null, sweep: false, forfeit: false };
  }

  const winner = top[0]!;
  const sweep = max === totalVotes && totalVotes >= 2;
  points[winner]! += POINTS.WIN * multiplier + (sweep ? POINTS.SWEEP * multiplier : 0);
  return { points, winnerAnswerId: winner, sweep, forfeit: false };
}

export interface LiarAnswer {
  id: string;
  kind: 'PLAYER' | 'TRUTH' | 'DECOY';
  authorIds: readonly string[];
}

export interface LiarScore {
  /** For the screen, by answer id: what its authors got (on the truth: what each finder got). */
  answerPoints: Record<string, number>;
  /** What actually goes on the scoreboard, by player id. */
  playerPoints: Record<string, number>;
}

/**
 * Scores one "مين الكذّاب" question. `votes` maps voter id → the answer they
 * believed was true.
 *   - picked the truth: +200×m for the voter
 *   - picked a player's fake: +100×m for each author of that fake
 *   - picked the AI's fake: nobody scores (the AI isn't playing)
 */
export function scoreLiar(
  answers: readonly LiarAnswer[],
  votes: Readonly<Record<string, string>>,
  multiplier: number,
): LiarScore {
  const answerPoints: Record<string, number> = {};
  const playerPoints: Record<string, number> = {};
  const add = (bucket: Record<string, number>, key: string, n: number) => {
    bucket[key] = (bucket[key] ?? 0) + n;
  };

  for (const [voterId, answerId] of Object.entries(votes)) {
    const answer = answers.find((a) => a.id === answerId);
    if (!answer) continue;
    if (answer.kind === 'TRUTH') {
      const points = LIAR_POINTS.TRUTH * multiplier;
      answerPoints[answer.id] = points;
      add(playerPoints, voterId, points);
    } else if (answer.kind === 'PLAYER') {
      const points = LIAR_POINTS.FOOLED * multiplier;
      add(answerPoints, answer.id, points);
      for (const authorId of answer.authorIds) add(playerPoints, authorId, points);
    }
  }
  return { answerPoints, playerPoints };
}

/** Each bet is won (+bet) if its player found the truth, lost (-bet) if they were fooled. */
export function settleBets(matchup: {
  answers: readonly LiarAnswer[];
  votes: Readonly<Record<string, string>>;
  bets: Readonly<Record<string, number>> | null;
}): Record<string, number> {
  const settled: Record<string, number> = {};
  for (const [voterId, bet] of Object.entries(matchup.bets ?? {})) {
    if (bet <= 0) continue;
    const picked = matchup.answers.find((a) => a.id === matchup.votes[voterId]);
    settled[voterId] = picked?.kind === 'TRUTH' ? bet : -bet;
  }
  return settled;
}
