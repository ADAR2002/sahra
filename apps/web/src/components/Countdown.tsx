import { useCountdown } from '../hooks/useCountdown';

const SIZES = { sm: 'size-12 text-xl', lg: 'size-24 text-5xl' };

export function Countdown({
  deadline,
  size = 'lg',
}: {
  deadline: number | null;
  size?: keyof typeof SIZES;
}) {
  const left = useCountdown(deadline);
  if (left === null) return null;
  return (
    <div
      role="timer"
      aria-label={`باقي ${left} ثانية`}
      className={`grid shrink-0 place-items-center rounded-full border-4 font-extrabold tabular-nums ${SIZES[size]} ${left <= 5 ? 'animate-pulse border-rose-400 text-rose-300' : 'border-amber-400 text-amber-300'}`}
    >
      {left}
    </div>
  );
}
