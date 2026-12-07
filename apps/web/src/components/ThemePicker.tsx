import { THEMES, type ThemeChoice } from '@sahra/shared';
import { useState } from 'react';
import { errorMessage } from '../lib/errors';
import { selectTheme } from '../lib/room-actions';

const CHOICES: { id: ThemeChoice; title: string; emoji: string }[] = [
  { id: 'random', title: 'عشوائي', emoji: '🎲' },
  ...THEMES,
];

export function themeLabel(choice: ThemeChoice): string {
  const theme = CHOICES.find((c) => c.id === choice);
  return theme ? `${theme.emoji} ${theme.title}` : choice;
}

/** Lobby chips for the round's theme. The server decides who may change it. */
export function ThemePicker({ current }: { current: ThemeChoice }) {
  const [error, setError] = useState<string | null>(null);

  const onPick = async (theme: ThemeChoice) => {
    if (theme === current) return;
    const res = await selectTheme(theme);
    setError(res.ok ? null : errorMessage(res.error.code));
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-xl text-indigo-300">شو موضوع السهرة؟</p>
      <div
        role="radiogroup"
        aria-label="موضوع السهرة"
        className="flex flex-wrap justify-center gap-2"
      >
        {CHOICES.map((c) => {
          const selected = c.id === current;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => void onPick(c.id)}
              className={`rounded-full px-4 py-2 text-lg font-bold transition ${
                selected
                  ? 'bg-amber-400 text-indigo-950'
                  : 'bg-indigo-900/70 text-indigo-100 hover:bg-indigo-800'
              }`}
            >
              {c.emoji} {c.title}
            </button>
          );
        })}
      </div>
      {error && <p className="text-rose-300">{error}</p>}
    </div>
  );
}
