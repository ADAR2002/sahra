import type { ClientToServerEvents } from './events.js';

/**
 * Convention: every client→server event has exactly two params: (payload, ack).
 * These helpers pull those two types out of the contract.
 */
export type IntentName = keyof ClientToServerEvents;
export type IntentPayload<E extends IntentName> = Parameters<ClientToServerEvents[E]>[0];
export type IntentResponse<E extends IntentName> = Parameters<ClientToServerEvents[E]>[1] extends (
  res: infer R,
) => void
  ? R
  : never;

/** The bit of a socket.io-client Socket that `sendIntent` needs. */
interface AckCapableSocket {
  timeout(ms: number): {
    // socket.io-client types `timeout().emitWithAck` as returning `any` (its FirstArg
    // helper can't see past the added `err` param). We restore the real type below.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    emitWithAck(event: string, ...args: any[]): Promise<any>;
  };
}

/**
 * Send an intent and await the server's ack, fully typed.
 * Rejects if the server doesn't answer within `timeoutMs` (e.g. connection dropped).
 */
export async function sendIntent<E extends IntentName>(
  socket: AckCapableSocket,
  event: E,
  payload: IntentPayload<E>,
  timeoutMs = 3_000,
): Promise<IntentResponse<E>> {
  return (await socket.timeout(timeoutMs).emitWithAck(event, payload)) as IntentResponse<E>;
}
