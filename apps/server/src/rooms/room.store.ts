import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../config/env.js';
import { ROOM_SCHEMA, type RoomState } from '../game/room.state.js';
import { REDIS } from '../redis/redis.module.js';

/**
 * Persists rooms in Redis as one JSON string per room: room:{CODE}.
 * The reducer works on the whole state anyway, and a room is a few KB at most.
 * Every write refreshes the TTL, so abandoned rooms disappear on their own.
 */
@Injectable()
export class RoomStore {
  private readonly ttlSeconds: number;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    config: ConfigService<Env, true>,
  ) {
    this.ttlSeconds = config.get('ROOM_TTL_SECONDS', { infer: true });
  }

  async get(code: string): Promise<RoomState | null> {
    const raw = await this.redis.get(key(code));
    if (!raw) return null;
    // Our own data, written by save(), so no full validation. But it outlives
    // deploys: a room saved by an older version of the server is treated as gone.
    const state = JSON.parse(raw) as RoomState;
    return state.schema === ROOM_SCHEMA ? state : null;
  }

  /** Atomically claims the code. Returns false if a room with this code already exists. */
  async create(state: RoomState): Promise<boolean> {
    const res = await this.redis.set(
      key(state.code),
      JSON.stringify(state),
      'EX',
      this.ttlSeconds,
      'NX',
    );
    return res === 'OK';
  }

  /**
   * Saves the room AND keeps the deadline index in step, in one MULTI (both or
   * neither). The index is a sorted set (code → deadline) so that after a
   * restart we can find every room whose timer must be re-armed with one read.
   */
  async save(state: RoomState): Promise<void> {
    const tx = this.redis
      .multi()
      .set(key(state.code), JSON.stringify(state), 'EX', this.ttlSeconds);
    if (state.deadline === null) tx.zrem(DEADLINES, state.code);
    else tx.zadd(DEADLINES, state.deadline, state.code);
    await tx.exec();
  }

  async listDeadlines(): Promise<{ code: string; deadline: number }[]> {
    const flat = await this.redis.zrange(DEADLINES, 0, -1, 'WITHSCORES');
    const out: { code: string; deadline: number }[] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      out.push({ code: flat[i]!, deadline: Number(flat[i + 1]) });
    }
    return out;
  }

  /** Rooms with a running phase timer, i.e. games in progress (the lobby has none). */
  async countTimed(): Promise<number> {
    return this.redis.zcard(DEADLINES);
  }

  /** For rooms that expired while a deadline was still indexed. */
  async removeDeadline(code: string): Promise<void> {
    await this.redis.zrem(DEADLINES, code);
  }
}

const key = (code: string) => `room:${code}`;
const DEADLINES = 'deadlines';
