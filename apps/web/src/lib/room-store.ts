import type { RoomView, SessionEndReason } from '@sahra/shared';
import { useSyncExternalStore } from 'react';
import { hostSession, playerSession } from './session';
import { getSocket } from './socket';

/**
 * The latest room snapshot from the server, kept OUTSIDE React so it survives
 * page/component remounts. The server is the source of truth; this is just a cache
 * of its last broadcast.
 */
export interface RoomSnapshot {
  room: RoomView | null;
  ended: SessionEndReason | null;
}

let snapshot: RoomSnapshot = { room: null, ended: null };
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
    update({ room, ended: null });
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
    update({ room: null, ended: reason });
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
  update({ room, ended: null });
}

export function clearEnded(): void {
  update({ ended: null });
}
