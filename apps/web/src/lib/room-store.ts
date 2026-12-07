import type { CommentaryLine, MeView, RoomView, SessionEndReason } from '@sahra/shared';
import { useSyncExternalStore } from 'react';
import { syncClock } from './clock';
import { hostSession, playerSession } from './session';
import { getSocket } from './socket';

/**
 * The latest room snapshot from the server, kept OUTSIDE React so it survives
 * page/component remounts. The server is the source of truth; this is just a cache
 * of its last broadcast.
 */
export interface RoomSnapshot {
  room: RoomView | null;
  /** This player's private view (phones only): their prompts, whether they may vote. */
  me: MeView | null;
  ended: SessionEndReason | null;
  /** The AI host's latest line (host screen only shows it). */
  line: CommentaryLine | null;
}

let snapshot: RoomSnapshot = { room: null, me: null, ended: null, line: null };
const listeners = new Set<() => void>();
let wired = false;

function update(patch: Partial<RoomSnapshot>): void {
  snapshot = { ...snapshot, ...patch }; // new object => React re-renders
  listeners.forEach((l) => l());
}

function wireSocket(): void {
  if (wired) return;
  wired = true;
  const socket = getSocket();

  socket.on('room:state', (room) => {
    const current = snapshot.room;
    // Ignore an out-of-date snapshot of the same room (e.g. an ack racing a broadcast).
    if (current && current.code === room.code && room.version < current.version) return;
    syncClock(room.serverNow);
    update({ room, ended: null });
  });

  socket.on('me:state', (me) => update({ me }));

  socket.on('commentary:line', (line) => {
    const current = snapshot.line;
    // A finished line never goes back to "still typing".
    if (current?.id === line.id && current.done && !line.done) return;
    update({ line });
  });

  socket.on('session:ended', ({ reason }) => {
    if (reason === 'REPLACED') {
      // The seat now lives in another tab/device. Don't auto-rejoin here, or the two
      // tabs would keep stealing it from each other.
      playerSession.forgetInThisTab();
      hostSession.forgetInThisTab();
    } else {
      playerSession.clear();
    }
    update({ room: null, me: null, ended: reason, line: null });
  });
}

function subscribe(listener: () => void): () => void {
  wireSocket();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useRoom(): RoomSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot);
}

export function setRoom(room: RoomView | null): void {
  if (room) syncClock(room.serverNow);
  update(room ? { room, ended: null } : { room: null, me: null, ended: null });
}

/** For tests: put the store in a given state. */
export function setSnapshot(next: Partial<RoomSnapshot>): void {
  update(next);
}

export function clearEnded(): void {
  update({ ended: null });
}
