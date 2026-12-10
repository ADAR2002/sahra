import { useRef } from 'react';
import { setMuted, unlockAudio, useSoundState } from '../lib/sound';

/**
 * Host screen sound switch. Browsers keep sound off until the page is
 * clicked, so the first press both unlocks audio and turns it on.
 */
export function SoundToggle({ className = '' }: { className?: string }) {
  const { muted, unlocked } = useSoundState();
  const on = unlocked && !muted;
  // The page unlocks audio on pointerdown, before this click lands: remember
  // what the button showed when the press began, or "turn on" would read as "turn off".
  const onAtPress = useRef<boolean | null>(null);

  const onClick = () => {
    const wasOn = onAtPress.current ?? on;
    onAtPress.current = null;
    unlockAudio();
    setMuted(wasOn);
  };

  return (
    <button
      type="button"
      onPointerDown={() => (onAtPress.current = on)}
      onClick={onClick}
      aria-pressed={on}
      className={`rounded-full bg-indigo-900/80 px-4 py-2 text-lg font-bold text-indigo-100 hover:bg-indigo-800 ${className}`}
    >
      {on ? '🔊 الصوت شغّال' : unlocked ? '🔇 الصوت مسكّر' : '🔈 شغّل الصوت'}
    </button>
  );
}
