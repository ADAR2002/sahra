import { Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type { GameError } from '../game/room.errors.js';
import { generateRoomCode } from '../game/room-code.js';
import { createRoom, reduce } from '../game/room.reducer.js';
import type { RoomEffect, RoomEvent, RoomState } from '../game/room.state.js';
import { KeyedQueue } from './keyed-queue.js';
import { RoomStore } from './room.store.js';
import { hashSessionToken, newSessionToken } from './session-token.js';

export type DispatchResult =
  | { ok: true; state: RoomState; effects: RoomEffect[]; changed: boolean }
  | { ok: false; error: GameError | { code: 'ROOM_NOT_FOUND'; message: string } };

const MAX_CODE_ATTEMPTS = 20;

/**
 * The "imperative shell" around the pure reducer: owns the clock, randomness,
 * persistence and per-room serialization. Knows nothing about sockets.
 */
@Injectable()
export class RoomsService {
  private readonly queue = new KeyedQueue();

  constructor(private readonly store: RoomStore) {}

  async createRoom(hostSocketId: string): Promise<{ state: RoomState; hostToken: string }> {
    const hostToken = newSessionToken();
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
      const state = createRoom(
        {
          code: generateRoomCode(randomInt),
          hostTokenHash: hashSessionToken(hostToken),
          hostSocketId,
        },
        { now: Date.now() },
      );
      // SET NX: if two hosts roll the same code at once, exactly one wins; the other retries.
      if (await this.store.create(state)) return { state, hostToken };
    }
    throw new Error('Could not find a free room code');
  }

  /** load → reduce → save, serialized per room. */
  dispatch(code: string, event: RoomEvent): Promise<DispatchResult> {
    return this.queue.run(code, async (): Promise<DispatchResult> => {
      const state = await this.store.get(code);
      if (!state)
        return { ok: false, error: { code: 'ROOM_NOT_FOUND', message: 'Room not found' } };

      const result = reduce(state, event, { now: Date.now() });
      if (!result.ok) return result;

      const changed = result.state !== state;
      if (changed) await this.store.save(result.state);
      return { ...result, changed };
    });
  }
}
