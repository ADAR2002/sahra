import 'reflect-metadata';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import type { Env } from './config/env.js';
import { configureApp } from './configure-app.js';

async function bootstrap(): Promise<void> {
  // Production logs are one JSON object per line: easy to grep, filter and ship.
  const json = process.env.NODE_ENV === 'production';
  const app = configureApp(
    await NestFactory.create(AppModule, json ? { logger: new ConsoleLogger({ json: true }) } : {}),
  );
  const port = app.get<ConfigService<Env, true>>(ConfigService).get('SERVER_PORT', { infer: true });
  await app.listen(port);
  Logger.log(`Sahra server listening on http://localhost:${port}`, 'Bootstrap');
}

void bootstrap();
