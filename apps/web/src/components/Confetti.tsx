import { useState } from 'react';

const COLORS = ['#fbbf24', '#34d399', '#f472b6', '#60a5fa', '#a78bfa', '#f87171'];

interface Bit {
  left: number;
  delay: number;
  duration: number;
  size: number;
  color: string;
}

function makeBits(count: number): Bit[] {
  return Array.from({ length: count }, (_, i) => ({
    left: Math.random() * 100,
    delay: Math.random() * 2.5,
    duration: 2.8 + Math.random() * 2,
    size: 8 + Math.random() * 8,
    color: COLORS[i % COLORS.length]!,
  }));
}

/** Paper bits falling over the whole screen for a few seconds. CSS only; hidden for reduced motion. */
export function Confetti({ count = 90 }: { count?: number }) {
  // Random once per mount, not on every render.
  const [bits] = useState(() => makeBits(count));
  return (
    <div aria-hidden="true" className="confetti">
      {bits.map((b, i) => (
        <span
          key={i}
          style={{
            left: `${b.left}%`,
            width: b.size,
            height: b.size * 0.45,
            background: b.color,
            animationDelay: `${b.delay}s`,
            animationDuration: `${b.duration}s`,
          }}
        />
      ))}
    </div>
  );
}
