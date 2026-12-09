import { CHARACTERS, characterOf, type RoomView } from '@sahra/shared';
import { useState } from 'react';
import { errorMessage } from '../lib/errors';
import { pickCharacter } from '../lib/room-actions';
import { CharacterFace } from './PlayerAvatar';

/** Lobby: who I am, and a grid to become someone else (taken ones show their owner). */
export function CharacterPicker({
  room,
  meId,
  big = false,
}: {
  room: RoomView;
  meId: string;
  /** Lobby with a TV: my face is the page's centrepiece. */
  big?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const me = room.players.find((p) => p.id === meId);
  if (!me) return null;
  const owner = new Map(room.players.map((p) => [p.character, p]));

  const choose = async (character: number) => {
    const res = await pickCharacter(character);
    setError(res.ok ? null : errorMessage(res.error.code));
    if (res.ok) setOpen(false);
  };

  return (
    <section className="flex w-full flex-col items-center gap-2">
      <CharacterFace character={me.character} size={big ? 'lg' : 'md'} />
      <p className="text-indigo-200">إنت «{characterOf(me.character).name}»</p>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="rounded-full bg-indigo-800 px-4 py-1.5 text-sm font-bold hover:bg-indigo-700"
      >
        {open ? 'خلص، هيك منيح 👌' : 'غيّر شخصيتك 🎭'}
      </button>
      {open && (
        <ul className="grid w-full grid-cols-4 gap-2" aria-label="الشخصيات">
          {CHARACTERS.map((c, id) => {
            const taken = owner.get(id);
            const mine = taken?.id === meId;
            return (
              <li key={c.name}>
                <button
                  type="button"
                  disabled={!!taken}
                  onClick={() => void choose(id)}
                  aria-label={taken && !mine ? `${c.name} (مع ${taken.nickname})` : c.name}
                  aria-pressed={mine}
                  className={`flex w-full flex-col items-center gap-1 rounded-2xl p-1.5 text-[11px] leading-tight ${mine ? 'bg-amber-400/25 ring-2 ring-amber-300' : 'bg-indigo-900/60 enabled:hover:bg-indigo-800'} disabled:cursor-not-allowed`}
                >
                  <CharacterFace character={id} size="sm" dim={!!taken && !mine} />
                  <span className={taken && !mine ? 'text-indigo-400' : ''}>
                    {taken && !mine ? taken.nickname : c.name}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}
    </section>
  );
}
