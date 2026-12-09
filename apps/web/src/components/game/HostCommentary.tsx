import type { CommentaryMoment } from '@sahra/shared';
import { useRoom } from '../../lib/room-store';

/**
 * «الحكواتي»'s speech bubble. Shows the line for THIS moment only (a line
 * from an earlier round or game is never shown), growing word by word as
 * the server streams it.
 */
export function HostCommentary({
  moment,
  round,
  compact = false,
}: {
  moment: CommentaryMoment;
  round: number;
  /** On a phone («سهرة بلا تلفزيون»): smaller. */
  compact?: boolean;
}) {
  const { line } = useRoom();
  if (!line || line.moment !== moment || line.round !== round) return null;
  const typing = !line.done;

  return (
    <figure
      className={`flex w-full max-w-4xl items-start text-start ${compact ? 'gap-2' : 'gap-4'}`}
      aria-live="polite"
    >
      <span className={compact ? 'text-3xl' : 'text-6xl'} aria-hidden="true">
        🎙️
      </span>
      <div
        className={`flex-1 rounded-3xl rounded-ss-md bg-white/10 ${compact ? 'px-4 py-2' : 'px-8 py-4'}`}
      >
        <figcaption className={`font-bold text-amber-300 ${compact ? 'text-xs' : 'text-lg'}`}>
          الحكواتي
        </figcaption>
        {line.text ? (
          <p className={`leading-relaxed font-bold ${compact ? 'text-base' : 'text-3xl'}`}>
            {line.text}
            {typing && <span className="typing-caret" aria-hidden="true" />}
          </p>
        ) : (
          <p className="flex h-12 items-center gap-2" aria-label="الحكواتي عم يفكّر">
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
          </p>
        )}
      </div>
    </figure>
  );
}
