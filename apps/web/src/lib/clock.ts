/**
 * Countdowns must agree with the SERVER's clock: a phone whose clock is 5s fast
 * would otherwise show 5s less than everyone else. Every snapshot carries the
 * server's time, so we keep the difference and correct with it.
 *
 * Simplification: ignores network delay (tens of ms), which is fine for a
 * countdown shown in whole seconds. The server's deadline is the real one anyway.
 */
let offsetMs = 0;

export function syncClock(serverNow: number): void {
  offsetMs = serverNow - Date.now();
}

export function serverNow(): number {
  return Date.now() + offsetMs;
}
