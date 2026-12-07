import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { AnthropicProvider } from './anthropic.provider.js';
import { LlmService } from './llm.service.js';
import { LLM_PROVIDER, type LlmProvider } from './llm.types.js';
import { createMockLlm } from './mock.provider.js';
import { UsageLog } from './usage-log.js';

@Module({
  providers: [
    UsageLog,
    LlmService,
    {
      // Picked once at boot from LLM_PROVIDER. Swapping providers needs no code change.
      provide: LLM_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): LlmProvider | null => {
        const kind = config.get('LLM_PROVIDER', { infer: true });
        const logger = new Logger('AiModule');
        switch (kind) {
          case 'off':
            logger.log('LLM off: games use the built-in pack');
            return null;
          case 'mock':
            logger.log('LLM: mock (offline fake)');
            // A readable pace in dev, so the host screen visibly "types"; instant in tests.
            return createMockLlm({
              chunkDelayMs: config.get('NODE_ENV', { infer: true }) === 'test' ? 1 : 120,
            });
          case 'anthropic': {
            const model = config.get('LLM_MODEL', { infer: true });
            logger.log(`LLM: anthropic (${model})`);
            return new AnthropicProvider({
              model,
              effort: config.get('LLM_EFFORT', { infer: true }),
            });
          }
        }
      },
    },
  ],
  exports: [LlmService, UsageLog, LLM_PROVIDER],
})
export class AiModule {}
