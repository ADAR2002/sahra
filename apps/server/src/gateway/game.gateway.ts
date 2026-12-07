import { type BeforeApplicationShutdown, Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  type Ack,
  type CreateRoomResult,
  emptyPayloadSchema,
  fail,
  hostRejoinPayloadSchema,
  type JoinRoomResult,
  joinRoomPayloadSchema,
  kickPayloadSchema,
  ok,
  pingPayloadSchema,
  playerRejoinPayloadSchema,
  type PongPayload,
  type RoomView,
  type SocketSession,
} from '@sahra/shared';
import { randomUUID } from 'node:crypto';
import type { Actor, RoomEffect } from '../game/room.state.js';
import { toRoomView } from '../game/room.view.js';
import { type DispatchResult, RoomsService } from '../rooms/rooms.service.js';
import { hashSessionToken, newSessionToken } from '../rooms/session-token.js';
import { IntentError, parsePayload } from './intent-error.js';
import { type AppServer, type AppSocket, clientEvent } from './typed-events.js';

/** Socket.IO room ("channel") that every socket of a game room joins. */
const channel = (roomCode: string) => `room:${roomCode}`;

/**
 * Translates socket intents into domain events and carries out the reducer's effects.
 * Rule: identity comes from socket.data.session (set by the server), never from a payload.
 *
 * No CORS config on purpose: in dev, Vite proxies /socket.io to this server, and in
 * production nginx serves web + API from one origin. Same origin = no CORS.
 */
@WebSocketGateway()
export class GameGateway implements OnGatewayDisconnect, BeforeApplicationShutdown {
  private readonly logger = new Logger(GameGateway.name);
  private shuttingDown = false;

  @WebSocketServer() private readonly server: AppServer;

  constructor(private readonly rooms: RoomsService) {}

  // ── connection lifecycle ────────────────────────────────────────────────

  /**
   * When the SERVER is going away (deploy, restart), every socket disconnects at once.
   * Those players haven't left: they'll reconnect and rejoin in a second. So we don't
   * mark them offline in Redis (and Redis may already be closing anyway).
   */
  beforeApplicationShutdown(): void {
    this.shuttingDown = true;
  }

  handleDisconnect(socket: AppSocket): void {
    const session = socket.data.session;
    if (!session || this.shuttingDown) return;
    void this.rooms
      .dispatch(session.roomCode, { type: 'SOCKET_DISCONNECTED', socketId: socket.id })
      .then((result) => result.ok && this.publish(result))
      .catch((err: unknown) => this.logger.error('disconnect handling failed', err));
  }

  // ── host screen ─────────────────────────────────────────────────────────

  @SubscribeMessage(clientEvent('room:create'))
  createRoom(
    @ConnectedSocket() socket: AppSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack<CreateRoomResult>> {
    return this.handle(async () => {
      parsePayload(emptyPayloadSchema, body);
      this.requireNoSession(socket);
      const { state, hostToken } = await this.rooms.createRoom(socket.id);
      await this.attach(socket, { roomCode: state.code, role: 'host' });
      this.logger.log(`room ${state.code} created`);
      return { hostToken, room: toRoomView(state) };
    });
  }

  @SubscribeMessage(clientEvent('host:rejoin'))
  hostRejoin(
    @ConnectedSocket() socket: AppSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack<RoomView>> {
    return this.handle(async () => {
      const { roomCode, hostToken } = parsePayload(hostRejoinPayloadSchema, body);
      this.requireNoOtherSession(socket, { roomCode, role: 'host' });
      const result = this.expectOk(
        await this.rooms.dispatch(roomCode, {
          type: 'HOST_REJOINED',
          tokenHash: hashSessionToken(hostToken),
          socketId: socket.id,
        }),
      );
      await this.attach(socket, { roomCode, role: 'host' });
      this.publish(result);
      return toRoomView(result.state);
    });
  }

  @SubscribeMessage(clientEvent('room:kick'))
  kick(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      const { playerId } = parsePayload(kickPayloadSchema, body);
      const session = this.requireSession(socket);
      const result = this.expectOk(
        await this.rooms.dispatch(session.roomCode, {
          type: 'PLAYER_KICKED',
          actor: actorOf(session),
          playerId,
        }),
      );
      this.publish(result);
      return null;
    });
  }

  // ── phone ───────────────────────────────────────────────────────────────

  @SubscribeMessage(clientEvent('room:join'))
  join(
    @ConnectedSocket() socket: AppSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack<JoinRoomResult>> {
    return this.handle(async () => {
      const { roomCode, nickname } = parsePayload(joinRoomPayloadSchema, body);
      this.requireNoSession(socket);
      const playerId = randomUUID();
      const playerToken = newSessionToken();
      const result = this.expectOk(
        await this.rooms.dispatch(roomCode, {
          type: 'PLAYER_JOINED',
          playerId,
          nickname,
          tokenHash: hashSessionToken(playerToken),
          socketId: socket.id,
        }),
      );
      // Join the channel BEFORE broadcasting, so the new player gets the snapshot too.
      await this.attach(socket, { roomCode, role: 'player', playerId });
      this.publish(result);
      return { playerId, playerToken, room: toRoomView(result.state) };
    });
  }

  @SubscribeMessage(clientEvent('player:rejoin'))
  playerRejoin(
    @ConnectedSocket() socket: AppSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack<RoomView>> {
    return this.handle(async () => {
      const { roomCode, playerId, playerToken } = parsePayload(playerRejoinPayloadSchema, body);
      this.requireNoOtherSession(socket, { roomCode, role: 'player', playerId });
      const result = this.expectOk(
        await this.rooms.dispatch(roomCode, {
          type: 'PLAYER_REJOINED',
          playerId,
          tokenHash: hashSessionToken(playerToken),
          socketId: socket.id,
        }),
      );
      await this.attach(socket, { roomCode, role: 'player', playerId });
      this.publish(result);
      return toRoomView(result.state);
    });
  }

  @SubscribeMessage(clientEvent('room:leave'))
  leave(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      parsePayload(emptyPayloadSchema, body);
      const session = this.requireSession(socket);
      if (session.role !== 'player') throw new IntentError('NOT_ALLOWED', 'Only players can leave');
      const result = this.expectOk(
        await this.rooms.dispatch(session.roomCode, {
          type: 'PLAYER_LEFT',
          playerId: session.playerId,
        }),
      );
      await this.detach(socket);
      this.publish(result);
      return null;
    });
  }

  // ── host or VIP ─────────────────────────────────────────────────────────

  @SubscribeMessage(clientEvent('game:start'))
  start(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      parsePayload(emptyPayloadSchema, body);
      const session = this.requireSession(socket);
      const result = this.expectOk(
        await this.rooms.dispatch(session.roomCode, {
          type: 'GAME_STARTED',
          actor: actorOf(session),
        }),
      );
      this.publish(result);
      this.logger.log(`room ${session.roomCode} started`);
      return null;
    });
  }

  // ── diagnostics ─────────────────────────────────────────────────────────

  /** Returning a value from a handler sends it as the Socket.IO acknowledgement. */
  @SubscribeMessage(clientEvent('ping'))
  handlePing(@MessageBody() body: unknown): Ack<PongPayload> {
    const parsed = pingPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return fail('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid payload');
    }
    return ok({ sentAt: parsed.data.sentAt, serverTime: Date.now() });
  }

  // ── plumbing ────────────────────────────────────────────────────────────

  /**
   * Every intent goes through here so the client ALWAYS gets an ack. If a handler
   * threw instead, Nest would swallow it and the client's promise would just time out.
   */
  private async handle<T>(fn: () => Promise<T>): Promise<Ack<T>> {
    try {
      return ok(await fn());
    } catch (err) {
      if (err instanceof IntentError) return fail(err.code, err.message);
      this.logger.error('intent failed', err);
      return fail('INTERNAL_ERROR', 'Something went wrong');
    }
  }

  private expectOk(result: DispatchResult): Extract<DispatchResult, { ok: true }> {
    if (!result.ok) throw new IntentError(result.error.code, result.error.message);
    return result;
  }

  /** Carry out effects, then broadcast the new snapshot to everyone in the room. */
  private publish(result: Extract<DispatchResult, { ok: true }>): void {
    // Effects first: a kicked socket leaves the channel before the broadcast.
    result.effects.forEach((effect) => this.runEffect(effect));
    if (result.changed) {
      this.server.to(channel(result.state.code)).emit('room:state', toRoomView(result.state));
    }
  }

  private runEffect(effect: RoomEffect): void {
    switch (effect.type) {
      case 'END_SESSION': {
        // Single-instance lookup. With several servers this would go through the adapter.
        const target = this.server.sockets.sockets.get(effect.socketId);
        if (!target) return;
        target.emit('session:ended', { reason: effect.reason });
        void this.detach(target);
        return;
      }
    }
  }

  private async attach(socket: AppSocket, session: SocketSession): Promise<void> {
    socket.data.session = session;
    await socket.join(channel(session.roomCode));
  }

  private async detach(socket: AppSocket): Promise<void> {
    const session = socket.data.session;
    if (!session) return;
    socket.data.session = undefined;
    await socket.leave(channel(session.roomCode));
  }

  private requireSession(socket: AppSocket): SocketSession {
    const session = socket.data.session;
    if (!session) throw new IntentError('NOT_IN_ROOM', 'Join or create a room first');
    return session;
  }

  private requireNoSession(socket: AppSocket): void {
    if (socket.data.session) throw new IntentError('ALREADY_IN_ROOM', 'Already in a room');
  }

  /** Rejoining the SAME seat from the same socket is fine (idempotent); anything else isn't. */
  private requireNoOtherSession(socket: AppSocket, wanted: SocketSession): void {
    const current = socket.data.session;
    if (current && JSON.stringify(current) !== JSON.stringify(wanted)) {
      throw new IntentError('ALREADY_IN_ROOM', 'Already in a room');
    }
  }
}

function actorOf(session: SocketSession): Actor {
  return session.role === 'host'
    ? { role: 'host' }
    : { role: 'player', playerId: session.playerId };
}
