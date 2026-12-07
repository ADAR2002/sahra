import { LlmService } from '../src/ai/llm.service.js';
import type { LlmProvider } from '../src/ai/llm.types.js';
import type { UsageLog, UsageRecord } from '../src/ai/usage-log.js';

/** A UsageLog that remembers records in memory instead of writing to Redis. */
export class MemoryUsageLog {
  readonly records: UsageRecord[] = [];
  record(r: UsageRecord): Promise<void> {
    this.records.push(r);
    return Promise.resolve();
  }
}

/** An LlmService around any provider, without Nest or Redis. For unit tests. */
export function llmServiceFor(provider: LlmProvider | null) {
  const usage = new MemoryUsageLog();
  const llm = new LlmService(provider, usage as unknown as UsageLog);
  return { llm, usage };
}
