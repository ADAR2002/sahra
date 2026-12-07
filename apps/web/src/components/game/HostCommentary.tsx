import type { CommentaryMoment } from '@sahra/shared';
import { useRoom } from '../../lib/room-store';

/**
 * «الحكواتي»'s speech bubble. Shows the line for THIS moment only (a line
 * from an earlier round or game is never shown), growing word by word as
 * the server streams it.
 */
export function HostCommentary({ moment, round }: { moment: CommentaryMoment; round: number }) {
  const { line } = useRoom();
  if (!line || line.moment !== moment || line.round !== round) return null;
  const typing = !line.done;

  return (
    <figure className="flex w-full max-w-4xl items-start gap-4 text-start" aria-live="polite">
      <span className="text-6xl" aria-hidden="true">
        🎙️
      </span>
      <div className="flex-1 rounded-3xl rounded-ss-md bg-white/10 px-8 py-4">
        <figcaption className="text-lg font-bold text-amber-300">الحكواتي</figcaption>
        {line.text ? (
          <p className="text-3xl leading-relaxed font-bold">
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
