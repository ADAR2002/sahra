import { POINTS } from './rules.js';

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
