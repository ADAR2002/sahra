import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomTimers } from './room-timers.js';

describe('RoomTimers', () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }));
  afterEach(() => vi.useRealTimers());

  it('fires once at the deadline with the code and deadline', () => {
    const fired = vi.fn();
    const timers = new RoomTimers(fired);
    timers.set('ABCD', 1_000);
    vi.advanceTimersByTime(999);
    expect(fired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fired).toHaveBeenCalledExactlyOnceWith('ABCD', 1_000);
    expect(timers.size).toBe(0);
  });

  it('re-arming replaces the old timer; null cancels', () => {
    const fired = vi.fn();
    const timers = new RoomTimers(fired);
    timers.set('ABCD', 1_000);
    timers.set('ABCD', 5_000);
    vi.advanceTimersByTime(2_000);
    expect(fired).not.toHaveBeenCalled();
    timers.set('ABCD', null);
    vi.advanceTimersByTime(10_000);
    expect(fired).not.toHaveBeenCalled();
  });

  it('a deadline already in the past fires right away (e.g. after a restart)', () => {
    const fired = vi.fn();
    new RoomTimers(fired).set('ABCD', -500);
    vi.advanceTimersByTime(0);
    expect(fired).toHaveBeenCalledOnce();
  });

  it('clearAll() stops everything', () => {
    const fired = vi.fn();
    const timers = new RoomTimers(fired);
    timers.set('AAAA', 100);
    timers.set('BBBB', 200);
    timers.clearAll();
    vi.advanceTimersByTime(1_000);
    expect(fired).not.toHaveBeenCalled();
  });
});
