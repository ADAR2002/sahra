import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  type ClientToServerEvents,
  type IntentName,
  type IntentPayload,
  type CommentaryLine,
  type IntentResponse,
  type RoomView,
  sendIntent,
  type ServerToClientEvents,
  type MeView,
  type SessionEndReason,
} from '@sahra/shared';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module.js';
import { validateEnv } from '../src/config/env.js';
import { configureApp } from '../src/configure-app.js';

export interface TestServer {
  app: INestApplication;
  url: string;
  /** Redis key prefix of this server: pass it to another startServer() to share its data. */
  prefix: string;
  close(): Promise<void>;
}

export interface ServerOptions {
  prefix?: string;
  /** GAME_TIME_SCALE: 0.01 turns a 60s phase into 0.6s. */
  timeScale?: number;
  /** Which fake model to use. Never 'anthropic': tests must not spend money. */
  llm?: 'off' | 'mock';
  packsPerTheme?: number;
}

/**
 * Boots the real app on a random port. Each run gets its own Redis key prefix
 * and a short TTL, so tests never see (or leave behind) other data.
 *
 * Config is injected by overriding ConfigService, NOT by setting process.env:
 * ConfigModule.forRoot() reads and validates the env when app.module.ts is
 * IMPORTED, which happens before any test code runs.
 */
export async function startServer(options: ServerOptions = {}): Promise<TestServer> {
  const prefix = options.prefix ?? `sahra-test:${randomUUID()}:`;
  const env = validateEnv({
    ...process.env,
    NODE_ENV: 'test',
    REDIS_KEY_PREFIX: prefix,
    ROOM_TTL_SECONDS: '120',
    GAME_TIME_SCALE: String(options.timeScale ?? 1),
    // Forced, whatever .env says (ConfigModule copies .env into process.env).
    LLM_PROVIDER: options.llm ?? 'off',
    PACKS_PER_THEME: String(options.packsPerTheme ?? 1),
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ConfigService)
    .useValue(new ConfigService(env))
    .compile();
  const app = configureApp(moduleRef.createNestApplication());
  await app.listen(0);
  const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
  return { app, url: `http://127.0.0.1:${port}`, prefix, close: () => app.close() };
}

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** A fake phone/host screen: a real socket.io-client that remembers what it received. */
export class TestClient {
  readonly socket: ClientSocket;
  room: RoomView | null = null;
  me: MeView | null = null;
  /** Every snapshot received, oldest first: lets tests inspect phases they raced past. */
  readonly history: RoomView[] = [];
  endedReason: SessionEndReason | null = null;
  /** Every AI host update received (lines are re-sent whole as they grow). */
  readonly lines: CommentaryLine[] = [];

  private constructor(url: string) {
    this.socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    this.socket.on('room:state', (room) => {
      this.room = room;
      this.history.push(room);
    });
    this.socket.on('me:state', (me) => (this.me = me));
    this.socket.on('session:ended', ({ reason }) => (this.endedReason = reason));
    this.socket.on('commentary:line', (line) => this.lines.push(line));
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

  async waitForMe(predicate: (me: MeView) => boolean, timeoutMs = 2_000): Promise<MeView> {
    await waitUntil(() => this.me !== null && predicate(this.me), timeoutMs);
    return this.me!;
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
