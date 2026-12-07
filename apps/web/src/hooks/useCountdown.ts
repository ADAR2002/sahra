import { useEffect, useState } from 'react';
import { serverNow } from '../lib/clock';

/** Whole seconds left until `deadline` (server time), re-rendering 4×/s. Null if no deadline. */
export function useCountdown(deadline: number | null): number | null {
  const [, setTick] = useState(0);

  useEffect(() => {
    if (deadline === null) return;
    const id = setInterval(() => setTick((t) => t + 1), 250);
    return () => clearInterval(id);
  }, [deadline]);

  return deadline === null ? null : Math.max(0, Math.ceil((deadline - serverNow()) / 1000));
}
