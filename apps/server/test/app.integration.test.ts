import { sendIntent } from '@sahra/shared';
import { afterAll, assert, beforeAll, describe, expect, it } from 'vitest';
import { startServer, TestClient, type TestServer } from './helpers.js';

/**
 * Phase 0 smoke tests: real HTTP + a real socket. Needs Redis running.
 */
describe('server (integration)', () => {
  let server: TestServer;
  const clients: TestClient[] = [];

  beforeAll(async () => {
    server = await startServer();
  });

  afterAll(async () => {
    clients.forEach((c) => c.disconnect());
    await server.close();
  });

  it('GET /api/health reports Redis up', async () => {
    const res = await fetch(`${server.url}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'ok', redis: 'up' });
  });

  it('GET /api/metrics counts sockets and games, in the Prometheus text format', async () => {
    const host = await TestClient.connect(server.url);
    clients.push(host);
    const res = await fetch(`${server.url}/api/metrics`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
    const text = await res.text();
    expect(text).toMatch(/^# TYPE sahra_sockets_connected gauge$/m);
    expect(Number(/^sahra_sockets_connected (\d+)$/m.exec(text)?.[1])).toBeGreaterThanOrEqual(1);
    expect(text).toMatch(/^sahra_games_started_total 0$/m);
    expect(text).toMatch(/^sahra_host_lines_total\{source="ai"\} 0$/m);
    expect(text).toMatch(/^sahra_llm_cost_usd_total \d+\.\d{6}$/m);
  });

  it('answers a typed ping with a pong ack', async () => {
    const client = await TestClient.connect(server.url);
    clients.push(client);
    const res = await client.send('ping', { sentAt: 123 });
    assert(res.ok, 'expected a successful ack'); // narrows the Ack union to the success branch
    expect(res.data.sentAt).toBe(123);
    expect(res.data.serverTime).toBeTypeOf('number');
  });

  it('rejects an invalid payload instead of trusting it', async () => {
    const client = await TestClient.connect(server.url);
    clients.push(client);
    // Simulate a malicious/buggy client bypassing the types.
    const res = await sendIntent(client.socket, 'ping', { sentAt: 'now' } as never);
    expect(res).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
  });
});
