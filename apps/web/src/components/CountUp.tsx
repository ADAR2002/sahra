import { useEffect, useState } from 'react';
import { prefersReducedMotion } from '../lib/motion';

/** A number that counts from `from` up (or down) to `to`, after `delayMs`. */
export function CountUp({
  from,
  to,
  delayMs = 0,
  durationMs = 900,
}: {
  from: number;
  to: number;
  delayMs?: number;
  durationMs?: number;
}) {
  const [shown, setShown] = useState(() => (from === to || prefersReducedMotion() ? to : from));

  useEffect(() => {
    if (from === to || prefersReducedMotion()) return;
    let frame = 0;
    let started: number | null = null;
    const step = (now: number) => {
      started ??= now;
      const k = Math.min(1, (now - started) / durationMs);
      const eased = 1 - (1 - k) ** 3; // fast, then settles
      setShown(Math.round(from + (to - from) * eased));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    const timer = setTimeout(() => (frame = requestAnimationFrame(step)), delayMs);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [from, to, delayMs, durationMs]);

  return <span className="tabular-nums">{shown}</span>;
}
