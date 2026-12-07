import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../config/env.js';

/** Injection token. Use: constructor(@Inject(REDIS) private readonly redis: Redis) */
export const REDIS = Symbol('REDIS');

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const logger = new Logger('Redis');
        const client = new Redis(config.get('REDIS_URL', { infer: true }), {
          // Fail commands fast while disconnected instead of queueing them forever.
          maxRetriesPerRequest: 1,
          // Every key gets this prefix automatically ("sahra:room:BCDF"). Namespaces our
          // data in a shared Redis, and lets each test run use its own prefix.
          keyPrefix: config.get('REDIS_KEY_PREFIX', { infer: true }),
        });
        // ioredis retries forever with backoff. Log state *changes* only, not every retry.
        let healthy = true;
        client.on('ready', () => {
          healthy = true;
          logger.log('connected');
        });
        client.on('error', (err: Error) => {
          if (!healthy) return;
          healthy = false;
          logger.warn(`connection lost: ${err.message} (retrying in the background)`);
        });
        return client;
      },
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    // quit() waits for pending replies; if the connection is already dead it would
    // reject, so fall back to a hard disconnect.
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }
}
