import type { PlayerView } from '@sahra/shared';

// Full class names (not built from strings) so Tailwind can find them when scanning.
const COLORS = [
  'bg-rose-500',
  'bg-amber-400',
  'bg-emerald-500',
  'bg-sky-500',
  'bg-violet-500',
  'bg-pink-500',
  'bg-lime-400',
  'bg-orange-500',
];

const SIZES = {
  sm: 'size-9 text-base',
  md: 'size-14 text-2xl',
  lg: 'size-24 text-5xl',
};

export function PlayerAvatar({
  player,
  size = 'md',
}: {
  player: PlayerView;
  size?: keyof typeof SIZES;
}) {
  // First character as the user sees it (keeps emoji and Arabic letters whole).
  const initial = [...player.nickname][0] ?? '?';
  return (
    <div
      className={`relative grid shrink-0 place-items-center rounded-full font-extrabold text-indigo-950 ${SIZES[size]} ${COLORS[player.color % COLORS.length]} ${player.connected ? '' : 'opacity-35 grayscale'}`}
      aria-hidden
    >
      {initial}
      {player.isVip && <span className="absolute -top-3 text-xl">👑</span>}
    </div>
  );
}
