import type { RoomView } from '@sahra/shared';
import { useEffect, useRef } from 'react';
import { speak, stopSpeaking } from '../../lib/speech';

/** What a change of the room means for the voice: read these lines, stop, or carry on. */
export type SpeechAction = { say: string[] } | 'stop' | null;

/**
 * Pure, like soundCues: compares two snapshots, so a re-render or a
 * repeated snapshot never reads a question twice. The TV reads each
 * question as its vote opens (that's when it's on screen), and falls
 * silent when the vote ends before the reading does.
 */
export function speechAction(prev: RoomView | null, next: RoomView): SpeechAction {
  if (!prev || prev.code !== next.code) return null;
  const wasVoting = prev.phase === 'VOTING';
  const voting = next.phase === 'VOTING';
  const matchup = next.game?.matchup;

  if (voting && matchup) {
    const fresh = !wasVoting || prev.game?.matchupIndex !== next.game?.matchupIndex;
    if (!fresh) return null;
    const about = matchup.aboutPlayerId
      ? next.players.find((p) => p.id === matchup.aboutPlayerId)
      : undefined;
    return { say: [...(about ? [`معلومة عن ${about.nickname}`] : []), matchup.prompt] };
  }
  return wasVoting ? 'stop' : null;
}

/** Reads the host screen's questions aloud as the room changes. */
export function useHostSpeech(room: RoomView | null): void {
  const prev = useRef<RoomView | null>(null);
  useEffect(() => {
    if (!room) return;
    const action = speechAction(prev.current, room);
    if (action === 'stop') stopSpeaking();
    else if (action) speak(action.say);
    prev.current = room;
  }, [room]);
  useEffect(() => stopSpeaking, []);
}
