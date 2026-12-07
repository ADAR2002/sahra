/**
 * Runs async tasks one at a time PER KEY (different keys run in parallel).
 *
 * Why: every room change is read → reduce → write. If two players join at the
 * same instant, both could read the same old state and the second write would
 * erase the first player. Chaining tasks per room code makes them sequential.
 *
 * Limit: this lives in one Node process. With several server instances you'd
 * need a distributed lock or to route each room to one instance. Not needed
 * for a single VPS.
 */
export class KeyedQueue {
  private readonly tails = new Map<string, Promise<unknown>>();

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    // Run after the previous task, whether it succeeded or failed:
    // one failing task must not block the room forever.
    const result = previous.then(task, task);
    const tail = result.catch(() => undefined);
    this.tails.set(key, tail);
    // Clean up when the queue for this key drains, so the Map doesn't grow forever.
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }

  /** Number of keys with pending work. For tests. */
  get size(): number {
    return this.tails.size;
  }
}
