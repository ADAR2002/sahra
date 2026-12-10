import type { RoomScreen } from '@sahra/shared';
import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomInt } from 'node:crypto';
import type { Env } from '../config/env.js';
import type { GameError } from '../game/room.errors.js';
import { generateRoomCode } from '../game/room-code.js';
import { createRoom, reduce } from '../game/room.reducer.js';
import type { RoomEffect, RoomEvent, RoomState } from '../game/room.state.js';
import { DEFAULT_TIMINGS, scaleTimings, type Timings } from '../game/timings.js';
import { KeyedQueue } from './keyed-queue.js';
import { RoomTimers } from './room-timers.js';
import { RoomStore } from './room.store.js';
import { hashSessionToken, newSessionToken } from './session-token.js';

export type DispatchResult =
  | { ok: true; state: RoomState; effects: RoomEffect[]; changed: boolean }
  | { ok: false; error: GameError | { code: 'ROOM_NOT_FOUND'; message: string } };

export type DispatchSuccess = Extract<DispatchResult, { ok: true }>;

const MAX_CODE_ATTEMPTS = 20;

/**
 * The "imperative shell" around the pure reducer: owns the clock, randomness,
 * persistence, per-room serialization and phase timers. Knows nothing about sockets.
 */
@Injectable()
export class RoomsService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(RoomsService.name);
  private readonly queue = new KeyedQueue();
  private readonly timings: Timings;
  private readonly timers = new RoomTimers(
    (code, deadline) => void this.onDeadline(code, deadline),
  );
  /** Changes nobody asked for over a socket (timers): the gateway broadcasts them. */
  private onChange: (result: DispatchSuccess) => void = () => {};

  constructor(
    private readonly store: RoomStore,
    config: ConfigService<Env, true>,
  ) {
    this.timings = scaleTimings(DEFAULT_TIMINGS, config.get('GAME_TIME_SCALE', { infer: true }));
  }

  /** After a restart, re-arm every pending phase timer from Redis. */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const pending = await this.store.listDeadlines();
      for (const { code, deadline } of pending) this.timers.set(code, deadline);
      if (pending.length) this.logger.log(`re-armed ${pending.length} room timer(s)`);
    } catch (err) {
      // Not fatal: the server still works, those rooms just wait for a player action.
      this.logger.error('could not re-arm room timers', err);
    }
  }

  beforeApplicationShutdown(): void {
    this.timers.clearAll();
  }

  onRoomChanged(listener: (result: DispatchSuccess) => void): void {
    this.onChange = listener;
  }

  /** A room with a host screen, or (hostSocketId null, screen 'PHONES') «سهرة بلا تلفزيون». */
  async createRoom(
    hostSocketId: string | null,
    screen: RoomScreen = 'TV',
  ): Promise<{ state: RoomState; hostToken: string }> {
    const hostToken = newSessionToken();
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
      const state = createRoom(
        {
          code: generateRoomCode(randomInt),
          hostTokenHash: hashSessionToken(hostToken),
          hostSocketId,
          screen,
        },
        { now: Date.now() },
      );
      // SET NX: if two hosts roll the same code at once, exactly one wins; the other retries.
      if (await this.store.create(state)) return { state, hostToken };
    }
    throw new Error('Could not find a free room code');
  }

  /**
   * load → reduce → save → re-arm the timer, serialized per room.
   * `event` may be a function of the current state, for events that need a
   * lookup first (game start reads the room's theme to choose a pack).
   */
  dispatch(
    code: string,
    event: RoomEvent | ((state: RoomState) => Promise<RoomEvent>),
  ): Promise<DispatchResult> {
    return this.queue.run(code, async (): Promise<DispatchResult> => {
      const state = await this.store.get(code);
      if (!state)
        return { ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Room not found' } };

      const resolved = typeof event === 'function' ? await event(state) : event;
      const result = reduce(state, resolved, { now: Date.now(), timings: this.timings });
      if (!result.ok) return result;

      const changed = result.state !== state;
      if (changed) {
        await this.store.save(result.state);
        this.timers.set(code, result.state.deadline);
      }
      return { ...result, changed };
    });
  }

  /** The room as it is now, read in turn with the room's other changes. */
  snapshot(code: string): Promise<RoomState | null> {
    return this.queue.run(code, () => this.store.get(code));
  }

  private async onDeadline(code: string, deadline: number): Promise<void> {
    try {
      const result = await this.dispatch(code, { type: 'DEADLINE_REACHED', deadline });
      if (!result.ok) {
        if (result.error.code === 'ROOM_NOT_FOUND') await this.store.removeDeadline(code);
        return;
      }
      if (result.changed) this.onChange(result);
    } catch (err) {
      this.logger.error(`deadline handling failed for room ${code}`, err);
    }
  }
}
