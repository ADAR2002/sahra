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
