import { useEffect, useRef } from 'react';

/**
 * Keeps the screen on while `active` (a phone in a game, the TV screen).
 * The browser drops the lock whenever the tab is hidden, so it is asked for
 * again each time the tab comes back. Silently does nothing where unsupported.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;

    const request = async () => {
      try {
        const next = await navigator.wakeLock.request('screen');
        if (stopped) await next.release();
        else lock = next;
      } catch {
        // Denied (battery saver, not visible): the screen may sleep, that's all.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void request();
    };

    void request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release();
    };
  }, [active]);
}

/** A short buzz when the phone starts needing the player (their turn to answer or vote). */
export function useBuzz(needsYou: boolean): void {
  const before = useRef(needsYou);
  useEffect(() => {
    if (needsYou && !before.current) navigator.vibrate?.(80);
    before.current = needsYou;
  }, [needsYou]);
}
