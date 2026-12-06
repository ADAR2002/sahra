import { Controller, Get, HttpStatus, Inject, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  redis: 'up' | 'down';
  uptimeSeconds: number;
}

@Controller('health')
export class HealthController {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** GET /api/health — 200 when everything is up, 503 when Redis is unreachable. */
  @Get()
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
    const redisUp = await this.pingRedis();
    res.status(redisUp ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return {
      status: redisUp ? 'ok' : 'degraded',
      redis: redisUp ? 'up' : 'down',
      uptimeSeconds: Math.round(process.uptime()),
    };
  }

  private async pingRedis(): Promise<boolean> {
    try {
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('timeout')), 500).unref(),
      );
      return (await Promise.race([this.redis.ping(), timeout])) === 'PONG';
    } catch {
      return false;
    }
  }
}
