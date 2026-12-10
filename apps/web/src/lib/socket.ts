import {
  type Ack,
  type ClientToServerEvents,
  type IntentName,
  type IntentPayload,
  type IntentResponse,
  sendIntent,
  type ServerToClientEvents,
} from '@sahra/shared';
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

/** The error message `request` gives when the server didn't answer in time. */
export const TIMED_OUT = 'Request timed out';

/**
 * Like sendIntent, but never throws: a timeout (e.g. connection dropped mid-request)
 * becomes a normal error ack, so UI code only has one failure path to handle.
 */
export async function request<E extends IntentName>(
  event: E,
  payload: IntentPayload<E>,
): Promise<IntentResponse<E> | Ack<never>> {
  try {
    return await sendIntent(getSocket(), event, payload);
  } catch {
    return { ok: false, error: { code: 'INTERNAL_ERROR', message: TIMED_OUT } };
  }
}
