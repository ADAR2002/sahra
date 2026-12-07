import { useEffect } from 'react';
import { getSocket } from '../lib/socket';

/**
 * Runs `callback` now if connected, and again after EVERY (re)connection.
 * This is the heart of reconnection: Socket.IO reconnects the transport by itself,
 * but a new connection is a new socket on the server with no session, so we
 * re-identify (rejoin) each time.
 *
 * `callback` must be stable (module-level function or useCallback).
 */
export function useOnConnect(callback: () => void): void {
  useEffect(() => {
    const socket = getSocket();
    if (socket.connected) callback();
    socket.on('connect', callback);
    return () => {
      socket.off('connect', callback);
    };
  }, [callback]);
}
