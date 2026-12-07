import { Injectable } from '@nestjs/common';

/**
 * In-process counters for /api/metrics. Reset on restart, which Prometheus-style
 * scrapers expect from a `_total` counter. Numbers that must survive restarts
 * (model calls and cost) come from Redis instead, see MetricsController.
 */
@Injectable()
export class MetricsService {
  socketsConnected = 0;
  gamesStarted = 0;
  readonly hostLines = { ai: 0, fallback: 0 };

  socketConnected(): void {
    this.socketsConnected++;
  }

  socketDisconnected(): void {
    this.socketsConnected = Math.max(0, this.socketsConnected - 1);
  }

  gameStarted(): void {
    this.gamesStarted++;
  }

  hostLine(source: 'ai' | 'fallback'): void {
    this.hostLines[source]++;
  }
}
