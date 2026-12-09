import { characterOf, type PlayerView } from '@sahra/shared';

// One colour per character (same order as CHARACTERS). Full class names, not
// built from strings, so Tailwind can find them when scanning.
export const CHARACTER_COLORS = [
  'bg-amber-300', // 🦉
  'bg-orange-300', // 🐪
  'bg-rose-400', // 🦊
  'bg-pink-300', // 🐱
  'bg-lime-300', // 🐸
  'bg-emerald-400', // 🐢
  'bg-red-400', // 🌶️
  'bg-green-300', // 🍉
  'bg-yellow-600', // 🧆
  'bg-sky-300', // 🫖
  'bg-yellow-300', // 🐝
  'bg-teal-300', // 🌵
] as const;

const SIZES = {
  sm: 'size-9 text-xl',
  md: 'size-14 text-3xl',
  lg: 'size-24 text-6xl',
};

/** A character's face: its emoji on its colour. */
export function CharacterFace({
  character,
  size = 'md',
  dim = false,
}: {
  character: number;
  size?: keyof typeof SIZES;
  dim?: boolean;
}) {
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full leading-none ${SIZES[size]} ${CHARACTER_COLORS[character] ?? CHARACTER_COLORS[0]} ${dim ? 'opacity-35 grayscale' : ''}`}
      aria-hidden
    >
      {characterOf(character).emoji}
    </span>
  );
}

export function PlayerAvatar({
  player,
  size = 'md',
}: {
  player: PlayerView;
  size?: keyof typeof SIZES;
}) {
  return (
    <div className="relative shrink-0" aria-hidden>
      <CharacterFace character={player.character} size={size} dim={!player.connected} />
      {player.isVip && (
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 text-xl">👑</span>
      )}
    </div>
  );
}
