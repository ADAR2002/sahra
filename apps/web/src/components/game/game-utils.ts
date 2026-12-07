import type { AnswerKind, GameView, MatchupView, PlayerView, RoomView } from '@sahra/shared';

export const playerById = (room: RoomView, id: string): PlayerView | undefined =>
  room.players.find((p) => p.id === id);

/** Highest score first. Equal scores share a rank (1, 1, 3…). */
export function ranked(players: PlayerView[]): { player: PlayerView; rank: number }[] {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return sorted.map((player) => ({
    player,
    rank: 1 + sorted.filter((p) => p.score > player.score).length,
  }));
}

export function roundTitle(game: GameView): string {
  switch (game.roundKind) {
    case 'FINAL':
      return 'الجولة الأخيرة!';
    case 'LIAR':
      return 'مين الكذّاب؟';
    case 'PAIRS':
      return `الجولة ${game.round} من ${game.roundCount}`;
  }
}

export function roundHint(game: GameView): string {
  switch (game.roundKind) {
    case 'FINAL':
      return 'كلكن بتجاوبوا عنفس السؤال، وكلكن بتصوّتوا';
    case 'LIAR':
      return 'معلومة غريبة بس حقيقية: اكتبوا جواب كذّاب بينصدّق، وبعدين دوّروا عالجواب الصح';
    case 'PAIRS':
      return 'كل سؤال إلو لاعبين اتنين، والباقيين بيصوّتوا عالأهضم';
  }
}

export function roundEmoji(game: GameView): string {
  return game.roundKind === 'FINAL' ? '🔥' : game.roundKind === 'LIAR' ? '🤥' : '🎬';
}

/**
 * What one player earned on the matchup being revealed: their own answers'
 * points, plus (in LIAR) the points for having found the truth.
 */
export function myRevealPoints(matchup: MatchupView | null | undefined, meId: string): number {
  if (!matchup) return 0;
  return matchup.answers.reduce((sum, a) => {
    const r = a.reveal;
    if (!r) return sum;
    if (r.authorIds.includes(meId)) return sum + r.points;
    if (r.kind === 'TRUTH' && r.voterIds.includes(meId)) return sum + r.points;
    return sum;
  }, 0);
}

export const MEDALS = ['🥇', '🥈', '🥉'];

/** LIAR reveal order on the host: players' fakes, then the AI's fake, the truth last. */
export const REVEAL_ORDER: Record<AnswerKind, number> = { PLAYER: 0, DECOY: 1, TRUTH: 2 };
/** Seconds between two LIAR cards uncovering. */
export const REVEAL_STEP_S = 1.2;
