/**
 * One in-memory timer per room, for its CURRENT phase deadline.
 *
 * The timer is only a wake-up call: the truth (the deadline itself) lives in the
 * room state in Redis. When the timer fires, the service dispatches
 * DEADLINE_REACHED and the reducer decides whether it still matters. So a lost
 * timer (server restart) is re-created from Redis, and a stale one is harmless.
 */
export class RoomTimers {
  private readonly timers = new Map<string, { deadline: number; handle: NodeJS.Timeout }>();

  constructor(private readonly onFire: (code: string, deadline: number) => void) {}

  /** Arms (or re-arms) the room's timer. `null` means "no deadline": cancel it. */
  set(code: string, deadline: number | null, now = Date.now()): void {
    const existing = this.timers.get(code);
    if (existing?.deadline === deadline) return;
    if (existing) clearTimeout(existing.handle);
    this.timers.delete(code);
    if (deadline === null) return;

    const handle = setTimeout(
      () => {
        this.timers.delete(code);
        this.onFire(code, deadline);
      },
      Math.max(0, deadline - now),
    );
    this.timers.set(code, { deadline, handle });
  }

  clearAll(): void {
    for (const { handle } of this.timers.values()) clearTimeout(handle);
    this.timers.clear();
  }

  get size(): number {
    return this.timers.size;
  }
}
