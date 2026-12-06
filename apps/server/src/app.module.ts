import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './config/env.js';
import { GameGateway } from './gateway/game.gateway.js';
import { HealthController } from './health/health.controller.js';
import { RedisModule } from './redis/redis.module.js';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }), RedisModule],
  controllers: [HealthController],
  providers: [GameGateway],
})
export class AppModule {}
