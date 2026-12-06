import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type ClientToServerEvents, sendIntent, type ServerToClientEvents } from '@sahra/shared';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, assert, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Boots the real Nest app on a random port and talks to it over real HTTP and
 * a real socket.io-client — the same path a phone takes. Needs Redis running
 * (`docker compose up -d`).
 */
describe('server (integration)', () => {
  let app: INestApplication;
  let baseUrl: string;
  const sockets: ClientSocket[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.listen(0); // 0 = let the OS pick a free port
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    baseUrl = `http://localhost:${port}`;
  });

  afterEach(() => {
    sockets.splice(0).forEach((s) => s.disconnect());
  });

  afterAll(async () => {
    await app.close();
  });

  async function connect(): Promise<ClientSocket> {
    const socket: ClientSocket = io(baseUrl, { transports: ['websocket'], forceNew: true });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    return socket;
  }

  it('GET /api/health reports Redis up', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'ok', redis: 'up' });
  });

  it('answers a typed ping with a pong ack', async () => {
    const socket = await connect();
    const res = await sendIntent(socket, 'ping', { sentAt: 123 });
    assert(res.ok, 'expected a successful ack'); // narrows the Ack union to the success branch
    expect(res.data.sentAt).toBe(123);
    expect(res.data.serverTime).toBeTypeOf('number');
  });

  it('rejects an invalid payload instead of trusting it', async () => {
    const socket = await connect();
    // Simulate a malicious/buggy client bypassing the types.
    const res = await sendIntent(socket, 'ping', { sentAt: 'now' } as never);
    expect(res).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
  });
});
