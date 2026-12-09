import type { GameMode } from '@sahra/shared';
import { useState } from 'react';
import { errorMessage } from '../lib/errors';
import { selectMode } from '../lib/room-actions';

export const MODES: { id: GameMode; emoji: string; title: string; hint: string }[] = [
  { id: 'PARTY', emoji: '😂', title: 'سهرة الضحك', hint: 'أسئلة وأجوبة هضامة، من 3 لاعبين' },
  { id: 'LIAR', emoji: '🤥', title: 'مين الكذّاب؟', hint: 'معلومات غريبة وكذب بينصدّق، من 3 لاعبين' },
  { id: 'MAFIA', emoji: '🕵️', title: 'مافيا الحارة', hint: 'أدوار سرية ونقاش، من 5 لاعبين' },
];

export function modeLabel(mode: GameMode): string {
  const m = MODES.find((x) => x.id === mode)!;
  return `${m.emoji} ${m.title}`;
}

/** Lobby: which game the room plays. The server decides who may change it. */
export function ModePicker({
  current,
  modes = MODES.map((m) => m.id),
}: {
  current: GameMode;
  /** Which games to offer (a room with no screen can't play the Mafia). */
  modes?: GameMode[];
}) {
  const [error, setError] = useState<string | null>(null);

  const onPick = async (mode: GameMode) => {
    if (mode === current) return;
    const res = await selectMode(mode);
    setError(res.ok ? null : errorMessage(res.error.code));
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div role="radiogroup" aria-label="شو منلعب؟" className="flex flex-wrap justify-center gap-3">
        {MODES.filter((m) => modes.includes(m.id)).map((m) => {
          const selected = m.id === current;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => void onPick(m.id)}
              className={`flex flex-col items-center rounded-2xl px-6 py-3 transition ${
                selected
                  ? 'bg-amber-400 text-indigo-950'
                  : 'bg-indigo-900/70 text-indigo-100 hover:bg-indigo-800'
              }`}
            >
              <span className="text-2xl font-extrabold">
                {m.emoji} {m.title}
              </span>
              <span className={`text-sm ${selected ? 'text-indigo-900' : 'text-indigo-300'}`}>
                {m.hint}
              </span>
            </button>
          );
        })}
      </div>
      {error && <p className="text-rose-300">{error}</p>}
    </div>
  );
}
