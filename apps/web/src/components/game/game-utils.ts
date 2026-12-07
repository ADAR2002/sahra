import type { GameView, PlayerView, RoomView } from '@sahra/shared';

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
  return game.roundKind === 'FINAL'
    ? 'الجولة الأخيرة!'
    : `الجولة ${game.round} من ${game.roundCount}`;
}

export function roundHint(game: GameView): string {
  return game.roundKind === 'FINAL'
    ? 'كلكن بتجاوبوا عنفس السؤال، وكلكن بتصوّتوا'
    : 'كل سؤال إلو لاعبين اتنين، والباقيين بيصوّتوا عالأهضم';
}

export const MEDALS = ['🥇', '🥈', '🥉'];
