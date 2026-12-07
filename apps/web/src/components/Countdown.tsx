import { useEffect } from 'react';
import { useCountdown } from '../hooks/useCountdown';
import { play } from '../lib/sound';

const SIZES = { sm: 'size-12 text-xl', lg: 'size-24 text-5xl' };
/** The last seconds turn red, pulse, and (with `tick`) tick. */
const HURRY_S = 5;

export function Countdown({
  deadline,
  size = 'lg',
  tick = false,
}: {
  deadline: number | null;
  size?: keyof typeof SIZES;
  /** Tick every second at the end (the host screen; phones stay quiet). */
  tick?: boolean;
}) {
  const left = useCountdown(deadline);
  const hurry = left !== null && left > 0 && left <= HURRY_S;

  useEffect(() => {
    if (tick && hurry) play('tick');
  }, [tick, hurry, left]);

  if (left === null) return null;
  return (
    <div
      role="timer"
      aria-label={`باقي ${left} ثانية`}
      className={`grid shrink-0 place-items-center rounded-full border-4 font-extrabold tabular-nums ${SIZES[size]} ${hurry ? 'border-rose-400 text-rose-300' : 'border-amber-400 text-amber-300'}`}
    >
      {/* key: a new element each second, so the "pop" animation replays. */}
      <span key={left} className={hurry ? 'countdown-pop' : undefined}>
        {left}
      </span>
    </div>
  );
}
