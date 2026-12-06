import { sendIntent } from '@sahra/shared';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { getSocket } from '../lib/socket';

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected';

export interface ServerConnection {
  status: ConnectionStatus;
  /** Round-trip time of the last ping, or null if unknown. */
  latencyMs: number | null;
}

const PING_INTERVAL_MS = 5_000;

/**
 * The socket is state that lives OUTSIDE React. `useSyncExternalStore` is React's
 * built-in way to subscribe to such a store without tearing or stale reads.
 */
export function useServerConnection(): ServerConnection {
  const socket = getSocket();

  const status = useSyncExternalStore(
    (onChange) => {
      socket.on('connect', onChange);
      socket.on('disconnect', onChange);
      socket.io.on('reconnect_attempt', onChange);
      socket.io.on('reconnect_failed', onChange);
      return () => {
        socket.off('connect', onChange);
        socket.off('disconnect', onChange);
        socket.io.off('reconnect_attempt', onChange);
        socket.io.off('reconnect_failed', onChange);
      };
    },
    (): ConnectionStatus =>
      socket.connected ? 'connected' : socket.active ? 'connecting' : 'disconnected',
  );

  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  useEffect(() => {
    if (status !== 'connected') return;

    let cancelled = false;
    const measure = async (): Promise<void> => {
      try {
        const res = await sendIntent(socket, 'ping', { sentAt: Date.now() });
        if (!cancelled) setLatencyMs(res.ok ? Date.now() - res.data.sentAt : null);
      } catch {
        if (!cancelled) setLatencyMs(null); // ack timed out
      }
    };

    void measure();
    const id = setInterval(() => void measure(), PING_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [socket, status]);

  return { status, latencyMs: status === 'connected' ? latencyMs : null };
}
