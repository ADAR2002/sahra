import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../config/env.js';
import type { RoomState } from '../game/room.state.js';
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
    // Our own data, written by save(); trusted. (Validate here if the shape ever migrates.)
    return raw ? (JSON.parse(raw) as RoomState) : null;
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

  async save(state: RoomState): Promise<void> {
    await this.redis.set(key(state.code), JSON.stringify(state), 'EX', this.ttlSeconds);
  }
}

const key = (code: string) => `room:${code}`;
