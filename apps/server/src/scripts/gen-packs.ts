/**
 * Writes AI prompt packs ahead of time, so games never wait for a model.
 *
 *   pnpm gen:packs                     fill every theme up to PACKS_PER_THEME
 *   pnpm gen:packs --theme kitchen     only one theme
 *   pnpm gen:packs --extra 2           2 new packs per theme, however many exist
 *
 * Uses LLM_PROVIDER from .env (anthropic costs money; mock is free).
 */
import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { THEME_IDS, type ThemeId } from '@sahra/shared';
import { LlmService } from '../ai/llm.service.js';
import { ALL, UsageLog } from '../ai/usage-log.js';
import { type Env, validateEnv } from '../config/env.js';
import { ContentModule } from '../content/content.module.js';
import { ContentService } from '../content/content.service.js';
import { PackStore } from '../content/pack-store.js';
import { RedisModule } from '../redis/redis.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    RedisModule,
    ContentModule,
  ],
})
class GenPacksModule {}

async function main(): Promise<void> {
  const { values } = parseArgs({
    // `pnpm --filter ... gen:packs -- --theme x` passes the "--" through: skip it.
    args: process.argv.slice(2).filter((arg) => arg !== '--'),
    options: { theme: { type: 'string' }, extra: { type: 'string' } },
  });
  const themes: ThemeId[] = values.theme ? [values.theme as ThemeId] : [...THEME_IDS];
  if (themes.some((t) => !THEME_IDS.includes(t))) {
    throw new Error(`--theme must be one of: ${THEME_IDS.join(', ')}`);
  }
  const extra = values.extra === undefined ? undefined : Number(values.extra);

  const app = await NestFactory.createApplicationContext(GenPacksModule, {
    logger: ['log', 'warn', 'error'],
  });
  const logger = new Logger('gen:packs');
  try {
    if (!app.get(LlmService).enabled) {
      throw new Error('LLM_PROVIDER is off. Set it to anthropic (or mock) in apps/server/.env');
    }
    const target = app.get(ConfigService<Env, true>).get('PACKS_PER_THEME', { infer: true });
    const store = app.get(PackStore);
    const content = app.get(ContentService);
    const usage = app.get(UsageLog);
    const before = await usage.totals(ALL);

    for (const theme of themes) {
      const have = await store.count(theme);
      const want = extra ?? Math.max(0, target - have);
      if (want === 0) {
        logger.log(`${theme}: already has ${have} packs`);
        continue;
      }
      logger.log(`${theme}: has ${have}, writing ${want}...`);
      const written = await content.generate(theme, want);
      logger.log(`${theme}: wrote ${written} of ${want}`);
    }

    const after = await usage.totals(ALL);
    logger.log(
      `model calls: ${after.calls - before.calls} (${after.failures - before.failures} failed), ` +
        `cost: $${(after.usd - before.usd).toFixed(4)}`,
    );
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
