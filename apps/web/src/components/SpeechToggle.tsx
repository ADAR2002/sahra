import { unlockAudio } from '../lib/sound';
import { setSpeechEnabled, speak, useSpeechState } from '../lib/speech';

/**
 * Host screen switch for reading the questions aloud. Only shown when the
 * device has an Arabic voice; turning it on says hello, so you hear the voice.
 */
export function SpeechToggle({ className = '' }: { className?: string }) {
  const { supported, enabled, soundOn } = useSpeechState();
  if (!supported) return null;

  const onClick = () => {
    unlockAudio();
    setSpeechEnabled(!enabled);
    if (!enabled) speak(['أهلين! رح إقرالكن الأسئلة'], { evenIfLocked: true });
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={enabled}
      title={enabled && !soundOn ? 'بتشتغل لما يكون الصوت شغّال 🔊' : undefined}
      className={`rounded-full bg-indigo-900/80 px-4 py-2 text-lg font-bold text-indigo-100 hover:bg-indigo-800 ${className}`}
    >
      {enabled ? '🗣️ القراية شغّالة' : '🤐 القراية مسكّرة'}
    </button>
  );
}
