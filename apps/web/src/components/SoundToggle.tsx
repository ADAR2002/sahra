import { setMuted, unlockAudio, useSoundState } from '../lib/sound';

/**
 * Host screen sound switch. Browsers keep sound off until the page is
 * clicked, so the first press both unlocks audio and turns it on.
 */
export function SoundToggle({ className = '' }: { className?: string }) {
  const { muted, unlocked } = useSoundState();
  const on = unlocked && !muted;

  const onClick = () => {
    unlockAudio();
    if (unlocked) setMuted(!muted);
    else setMuted(false);
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`rounded-full bg-indigo-900/80 px-4 py-2 text-lg font-bold text-indigo-100 hover:bg-indigo-800 ${className}`}
    >
      {on ? '🔊 الصوت شغّال' : unlocked ? '🔇 الصوت مسكّر' : '🔈 شغّل الصوت'}
    </button>
  );
}
