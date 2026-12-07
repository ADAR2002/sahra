import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AiModule } from './ai/ai.module.js';
import { validateEnv } from './config/env.js';
import { CommentaryModule } from './commentary/commentary.module.js';
import { ContentModule } from './content/content.module.js';
import { GameGateway } from './gateway/game.gateway.js';
import { HealthController } from './health/health.controller.js';
import { MetricsController } from './metrics/metrics.controller.js';
import { MetricsService } from './metrics/metrics.service.js';
import { RedisModule } from './redis/redis.module.js';
import { RoomStore } from './rooms/room.store.js';
import { RoomsService } from './rooms/rooms.service.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    RedisModule,
    AiModule,
    ContentModule,
    CommentaryModule,
  ],
  controllers: [HealthController, MetricsController],
  providers: [RoomStore, RoomsService, GameGateway, MetricsService],
})
export class AppModule {}
