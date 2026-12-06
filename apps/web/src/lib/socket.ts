import type { ClientToServerEvents, ServerToClientEvents } from '@sahra/shared';
import { io, type Socket } from 'socket.io-client';

// Client generics are the mirror of the server's: <Listen = server→client, Emit = client→server>.
export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: AppSocket | undefined;

/**
 * One socket per browser tab, created lazily on first use.
 * `io()` with no URL connects to the page's own origin (Vite proxies it in dev).
 */
export function getSocket(): AppSocket {
  socket ??= io();
  return socket;
}
