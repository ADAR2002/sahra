import type {
  AnswerKind,
  GameMode,
  GameView,
  MatchupView,
  PlayerView,
  RoomView,
} from '@sahra/shared';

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

const LIAR_HINT = 'معلومة غريبة بس حقيقية: اكتبوا جواب كذّاب بينصدّق، وبعدين دوّروا عالجواب الصح';
const GROUP_HINT = 'كل سؤال عن واحد منكن: اكتبوا كذبة بتنصدّق عنو، وبعدين دوّروا عالصح';

const isLastRound = (game: GameView) => game.round === game.roundCount;

/** In «مين الكذّاب؟» mode every round is LIAR: rounds go by number, and the last one is special. */
export function roundTitle(game: GameView, mode: GameMode): string {
  if (mode === 'LIAR') {
    return isLastRound(game) ? 'السؤال الأخير!' : `الجولة ${game.round} من ${game.roundCount}`;
  }
  switch (game.roundKind) {
    case 'FINAL':
      return 'الجولة الأخيرة!';
    case 'LIAR':
      return 'مين الكذّاب؟';
    case 'PAIRS':
      return `الجولة ${game.round} من ${game.roundCount}`;
  }
}

export function roundHint(game: GameView, mode: GameMode): string {
  if (mode === 'LIAR') {
    if (game.round === 1) return game.groupFacts ? GROUP_HINT : LIAR_HINT;
    return isLastRound(game)
      ? `سؤال واحد بس، والنقاط ×${game.multiplier}!`
      : `نفس اللعبة، بس النقاط صارت ×${game.multiplier}`;
  }
  switch (game.roundKind) {
    case 'FINAL':
      return 'كلكن بتجاوبوا عنفس السؤال، وكلكن بتصوّتوا';
    case 'LIAR':
      return LIAR_HINT;
    case 'PAIRS':
      return 'كل سؤال إلو لاعبين اتنين، والباقيين بيصوّتوا عالأهضم';
  }
}

export function roundEmoji(game: GameView, mode: GameMode): string {
  if (mode === 'LIAR') return isLastRound(game) ? '🔥' : '🤥';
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
  }, matchup.result?.bets[meId] ?? 0);
}

/** "+200" / "−300": signed, with a real minus sign. */
export const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

export const MEDALS = ['🥇', '🥈', '🥉'];

/** LIAR reveal order on the host: players' fakes, then the AI's fake, the truth last. */
export const REVEAL_ORDER: Record<AnswerKind, number> = { PLAYER: 0, DECOY: 1, TRUTH: 2 };
/** Seconds between two LIAR cards uncovering, when there are few of them. */
export const REVEAL_STEP_S = 1.2;
/**
 * The truth (the last card) is out by this many seconds into the reveal, however
 * many cards: the server shows a reveal for 10s (liarRevealMs), so everyone gets
 * a few seconds to see it. 8 players make up to 10 cards: 9 × 1.2s would be too late.
 */
export const REVEAL_SPAN_S = 6;

/** Seconds between two cards uncovering, for a reveal of `cards` cards. */
export function revealStepS(cards: number): number {
  return cards < 2 ? REVEAL_STEP_S : Math.min(REVEAL_STEP_S, REVEAL_SPAN_S / (cards - 1));
}
