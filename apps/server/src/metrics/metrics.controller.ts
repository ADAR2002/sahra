import { Controller, Get, Header } from '@nestjs/common';
import { ALL, UsageLog } from '../ai/usage-log.js';
import { RoomStore } from '../rooms/room.store.js';
import { MetricsService } from './metrics.service.js';

type Metric = [name: string, type: 'gauge' | 'counter', help: string, value: number | string];

/**
 * GET /api/metrics: a handful of numbers in the Prometheus text format, so
 * `curl` reads them and any scraper can collect them. Not public: nginx
 * refuses this path from outside (deploy/nginx), read it from the server.
 */
@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly rooms: RoomStore,
    private readonly usage: UsageLog,
  ) {}

  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  async scrape(): Promise<string> {
    const [inProgress, llm] = await Promise.all([this.rooms.countTimed(), this.usage.totals(ALL)]);
    const m = this.metrics;
    const lines: Metric[] = [
      ['sahra_sockets_connected', 'gauge', 'Sockets connected right now.', m.socketsConnected],
      ['sahra_games_in_progress', 'gauge', 'Rooms with a game running.', inProgress],
      ['sahra_games_started_total', 'counter', 'Games started since boot.', m.gamesStarted],
      [
        'sahra_host_lines_total{source="ai"}',
        'counter',
        'AI host lines by source.',
        m.hostLines.ai,
      ],
      ['sahra_host_lines_total{source="fallback"}', 'counter', '', m.hostLines.fallback],
      ['sahra_llm_calls_total', 'counter', 'Model calls, all time (Redis).', llm.calls],
      ['sahra_llm_failures_total', 'counter', 'Failed model calls, all time.', llm.failures],
      ['sahra_llm_cost_usd_total', 'counter', 'Model cost in US$, all time.', llm.usd.toFixed(6)],
      [
        'process_uptime_seconds',
        'gauge',
        'Seconds since the process started.',
        Math.round(process.uptime()),
      ],
      ['process_resident_memory_bytes', 'gauge', 'Resident memory.', process.memoryUsage().rss],
    ];
    return format(lines);
  }
}

function format(metrics: Metric[]): string {
  const out: string[] = [];
  const described = new Set<string>();
  for (const [name, type, help, value] of metrics) {
    const base = name.replace(/\{.*$/, '');
    if (!described.has(base)) {
      described.add(base);
      out.push(`# HELP ${base} ${help}`, `# TYPE ${base} ${type}`);
    }
    out.push(`${name} ${value}`);
  }
  return `${out.join('\n')}\n`;
}
