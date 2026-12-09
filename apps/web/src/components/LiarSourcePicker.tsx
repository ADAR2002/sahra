import type { LiarSource } from '@sahra/shared';
import { useState } from 'react';
import { errorMessage } from '../lib/errors';
import { selectLiarSource } from '../lib/room-actions';

export const LIAR_SOURCES: { id: LiarSource; emoji: string; title: string; hint: string }[] = [
  { id: 'BUILTIN', emoji: '📚', title: 'أسئلة جاهزة', hint: 'معلومات غريبة عن الدنيا' },
  { id: 'GROUP', emoji: '👥', title: 'عن الشلّة', hint: 'كل واحد بيكتب معلومة غريبة عن حالو' },
];

export function liarSourceLabel(source: LiarSource): string {
  const s = LIAR_SOURCES.find((x) => x.id === source)!;
  return `${s.emoji} ${s.title}`;
}

/** Lobby, «مين الكذّاب؟»: built-in questions or the players' own. The server decides who may change it. */
export function LiarSourcePicker({ current }: { current: LiarSource }) {
  const [error, setError] = useState<string | null>(null);

  const onPick = async (source: LiarSource) => {
    if (source === current) return;
    const res = await selectLiarSource(source);
    setError(res.ok ? null : errorMessage(res.error.code));
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-xl text-indigo-300">منين الأسئلة؟</p>
      <div
        role="radiogroup"
        aria-label="منين الأسئلة؟"
        className="flex flex-wrap justify-center gap-2"
      >
        {LIAR_SOURCES.map((s) => {
          const selected = s.id === current;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => void onPick(s.id)}
              className={`flex flex-col items-center rounded-2xl px-5 py-2 transition ${
                selected
                  ? 'bg-amber-400 text-indigo-950'
                  : 'bg-indigo-900/70 text-indigo-100 hover:bg-indigo-800'
              }`}
            >
              <span className="text-lg font-bold">
                {s.emoji} {s.title}
              </span>
              <span className={`text-sm ${selected ? 'text-indigo-900' : 'text-indigo-300'}`}>
                {s.hint}
              </span>
            </button>
          );
        })}
      </div>
      {error && <p className="text-rose-300">{error}</p>}
    </div>
  );
}
