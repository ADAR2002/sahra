import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';
import type { LlmUsage } from './llm.types.js';
import { costUsd } from './pricing.js';

const TTL_SECONDS = 30 * 24 * 60 * 60;
/** The scope that sums up every call. */
export const ALL = 'all';

export interface UsageRecord {
  scope: string;
  promptKey: string;
  model: string;
  usage: LlmUsage;
  ms: number;
  ok: boolean;
}

export type UsageTotals = Record<
  'calls' | 'failures' | 'inputTokens' | 'outputTokens' | 'cacheWriteTokens' | 'cacheReadTokens',
  number
> & { usd: number };

/**
 * Every model call costs money, failed ones included. Each call gets one log
 * line, and running totals per scope ("packs:family", "moderation"...) are kept
 * in Redis, so `HGETALL sahra:usage:packs:family` answers "what did this cost?".
 * Cost is stored as integer micro-dollars: HINCRBY is atomic, floats would drift.
 */
@Injectable()
export class UsageLog {
  private readonly logger = new Logger('LlmUsage');

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async record(r: UsageRecord): Promise<void> {
    const usd = costUsd(r.model, r.usage);
    this.logger.log(
      `${r.ok ? 'ok' : 'FAILED'} ${r.promptKey} scope=${r.scope} model=${r.model} ` +
        `in=${r.usage.inputTokens} out=${r.usage.outputTokens} ` +
        `cacheW=${r.usage.cacheWriteTokens} cacheR=${r.usage.cacheReadTokens} ` +
        `cost=${usd === null ? '?' : `$${usd.toFixed(4)}`} ${r.ms}ms`,
    );
    try {
      const tx = this.redis.multi();
      // The scope's own totals, plus a grand total across everything.
      for (const key of [`usage:${r.scope}`, `usage:${ALL}`]) {
        tx.hincrby(key, 'calls', 1)
          .hincrby(key, 'failures', r.ok ? 0 : 1)
          .hincrby(key, 'inputTokens', r.usage.inputTokens)
          .hincrby(key, 'outputTokens', r.usage.outputTokens)
          .hincrby(key, 'cacheWriteTokens', r.usage.cacheWriteTokens)
          .hincrby(key, 'cacheReadTokens', r.usage.cacheReadTokens)
          .hincrby(key, 'microUsd', Math.round((usd ?? 0) * 1e6))
          .expire(key, TTL_SECONDS);
      }
      await tx.exec();
    } catch (err) {
      // Bookkeeping must never break the feature it is measuring.
      this.logger.warn(`could not save usage: ${(err as Error).message}`);
    }
  }

  async totals(scope: string): Promise<UsageTotals> {
    const raw = await this.redis.hgetall(`usage:${scope}`);
    const n = (field: string) => Number(raw[field] ?? 0);
    return {
      calls: n('calls'),
      failures: n('failures'),
      inputTokens: n('inputTokens'),
      outputTokens: n('outputTokens'),
      cacheWriteTokens: n('cacheWriteTokens'),
      cacheReadTokens: n('cacheReadTokens'),
      usd: n('microUsd') / 1e6,
    };
  }
}
