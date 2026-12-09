import type { RoomView } from '@sahra/shared';
import { useEffect, useRef } from 'react';
import { type Cue, play } from '../../lib/sound';
import { revealStepS } from './game-utils';

export interface CueAt {
  cue: Cue;
  /** Seconds from now. */
  delayS: number;
}

/**
 * Which sounds a change of the room deserves. Pure: compares the previous
 * snapshot with the new one, so a re-render or a repeated snapshot plays nothing.
 * (The countdown's ticks are played by <Countdown tick>.)
 */
export function soundCues(prev: RoomView | null, next: RoomView): CueAt[] {
  if (!prev || prev.code !== next.code) return [];
  const now = (cue: Cue): CueAt => ({ cue, delayS: 0 });

  if (next.phase === 'LOBBY') {
    return next.players.length > prev.players.length ? [now('join')] : [];
  }
  const entered = prev.phase !== next.phase;
  switch (next.phase) {
    case 'ROUND_INTRO':
    case 'MAFIA_ROLES':
      return entered ? [now('start')] : [];
    case 'MAFIA_NIGHT':
      return entered ? [now('night')] : [];
    case 'MAFIA_DAWN':
      return entered ? [now('dawn')] : [];
    case 'MAFIA_VERDICT':
      return entered ? [now('reveal')] : [];
    case 'GAME_OVER':
      return entered ? [now('win')] : [];
    case 'MATCHUP_REVEAL': {
      const sameMatchup = !entered && prev.game?.matchupIndex === next.game?.matchupIndex;
      if (sameMatchup) return [];
      const cues = [now('reveal')];
      const matchup = next.game?.matchup;
      if (next.game?.roundKind === 'LIAR' && matchup) {
        // The truth card uncovers last (see REVEAL_ORDER): ding with it.
        const cards = matchup.answers.length;
        cues.push({ cue: 'truth', delayS: (cards - 1) * revealStepS(cards) + 0.3 });
      }
      return cues;
    }
    default:
      return [];
  }
}

/** Plays the host screen's sounds as the room changes. */
export function useHostSounds(room: RoomView | null): void {
  const prev = useRef<RoomView | null>(null);
  useEffect(() => {
    if (!room) return;
    for (const { cue, delayS } of soundCues(prev.current, room)) play(cue, delayS);
    prev.current = room;
  }, [room]);
}
