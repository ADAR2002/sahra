import type { Server, Socket } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents, SocketData } from '@sahra/shared';

// Socket.IO generics order on the server: <Listen, Emit, InterServer, SocketData>.
export type AppServer = Server<ClientToServerEvents, ServerToClientEvents, object, SocketData>;
export type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, object, SocketData>;

/**
 * `@SubscribeMessage()` accepts any string, so a typo would silently never fire.
 * Wrapping the name in this helper makes it a compile error instead:
 *   @SubscribeMessage(clientEvent('pnig'))  // ✗ TS error
 */
export const clientEvent = <E extends keyof ClientToServerEvents>(event: E): E => event;
