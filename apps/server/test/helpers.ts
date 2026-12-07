import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type ClientToServerEvents,
  type IntentName,
  type IntentPayload,
  type IntentResponse,
  type RoomView,
  sendIntent,
  type ServerToClientEvents,
  type SessionEndReason,
} from '@sahra/shared';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';

export interface TestServer {
  app: INestApplication;
  url: string;
  close(): Promise<void>;
}

/**
 * Boots the real app on a random port. Each run gets its own Redis key prefix
 * and a short TTL, so tests never see (or leave behind) other data.
 */
export async function startServer(): Promise<TestServer> {
  process.env.REDIS_KEY_PREFIX = `sahra-test:${randomUUID()}:`;
  process.env.ROOM_TTL_SECONDS = '120';
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = configureApp(moduleRef.createNestApplication());
  await app.listen(0);
  const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
  return { app, url: `http://127.0.0.1:${port}`, close: () => app.close() };
}

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** A fake phone/host screen: a real socket.io-client that remembers what it received. */
export class TestClient {
  readonly socket: ClientSocket;
  room: RoomView | null = null;
  endedReason: SessionEndReason | null = null;

  private constructor(url: string) {
    this.socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    this.socket.on('room:state', (room) => (this.room = room));
    this.socket.on('session:ended', ({ reason }) => (this.endedReason = reason));
  }

  static async connect(url: string): Promise<TestClient> {
    const client = new TestClient(url);
    await new Promise<void>((resolve, reject) => {
      client.socket.once('connect', resolve);
      client.socket.once('connect_error', reject);
    });
    return client;
  }

  send<E extends IntentName>(event: E, payload: IntentPayload<E>): Promise<IntentResponse<E>> {
    return sendIntent(this.socket, event, payload);
  }

  /** Waits until the latest room snapshot satisfies `predicate`. */
  async waitForRoom(predicate: (room: RoomView) => boolean, timeoutMs = 2_000): Promise<RoomView> {
    await waitUntil(() => this.room !== null && predicate(this.room), timeoutMs);
    return this.room!;
  }

  disconnect(): void {
    this.socket.disconnect();
  }
}

export async function waitUntil(condition: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('waitUntil: timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}
