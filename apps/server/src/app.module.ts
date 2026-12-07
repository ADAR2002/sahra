import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './config/env.js';
import { CommentaryModule } from './commentary/commentary.module.js';
import { ContentModule } from './content/content.module.js';
import { GameGateway } from './gateway/game.gateway.js';
import { HealthController } from './health/health.controller.js';
import { RedisModule } from './redis/redis.module.js';
import { RoomStore } from './rooms/room.store.js';
import { RoomsService } from './rooms/rooms.service.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    RedisModule,
    ContentModule,
    CommentaryModule,
  ],
  controllers: [HealthController],
  providers: [RoomStore, RoomsService, GameGateway],
})
export class AppModule {}
