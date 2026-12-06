import type { Ack } from './ack.js';
import type { PingPayload, PongPayload } from './schemas.js';

/**
 * The socket contract. Socket.IO's generics take these interfaces on both sides:
 *   server: new Server<ClientToServerEvents, ServerToClientEvents>()
 *   client: io() as Socket<ServerToClientEvents, ClientToServerEvents>
 * Renaming or reshaping an event here breaks the build in both apps, not at runtime.
 */

/** Intents a client sends. The last parameter is the ack callback. */
export interface ClientToServerEvents {
  ping: (payload: PingPayload, ack: (res: Ack<PongPayload>) => void) => void;
}

/** Messages the server pushes. Empty for now; room/game state updates arrive in Phase 1. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ServerToClientEvents {}

/** Per-socket data the server attaches after handshake (playerId, roomCode... in Phase 1). */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SocketData {}
