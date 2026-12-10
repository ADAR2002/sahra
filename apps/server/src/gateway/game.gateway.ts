import { type BeforeApplicationShutdown, Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  type Ack,
  answerSubmitPayloadSchema,
  categoryPickPayloadSchema,
  characterPickPayloadSchema,
  createPhonesRoomPayloadSchema,
  type CreateRoomResult,
  emptyPayloadSchema,
  factSubmitPayloadSchema,
  fail,
  hostRejoinPayloadSchema,
  type JoinRoomResult,
  joinRoomPayloadSchema,
  kickPayloadSchema,
  mafiaNightPayloadSchema,
  mafiaVotePayloadSchema,
  ok,
  pingPayloadSchema,
  playerRejoinPayloadSchema,
  type PongPayload,
  roomLiarSourcePayloadSchema,
  roomModePayloadSchema,
  roomThemePayloadSchema,
  type RoomView,
  type SocketSession,
  voteCastPayloadSchema,
} from '@sahra/shared';
import { randomInt, randomUUID } from 'node:crypto';
import { CommentaryService } from '../commentary/commentary.service.js';
import { ContentService } from '../content/content.service.js';
import { MetricsService } from '../metrics/metrics.service.js';
import { ModerationService } from '../moderation/moderation.service.js';
import type { Actor, RoomEffect, RoomEvent, RoomState } from '../game/room.state.js';
import { toMeView, toRoomView } from '../game/room.view.js';
import { type DispatchResult, type DispatchSuccess, RoomsService } from '../rooms/rooms.service.js';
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
export class GameGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, BeforeApplicationShutdown
{
  private readonly logger = new Logger(GameGateway.name);
  /** Per socket: the seat it last took (dies with the socket). See SeatReceipt. */
  private readonly receipts = new WeakMap<AppSocket, SeatReceipt>();
  private shuttingDown = false;

  @WebSocketServer() private readonly server: AppServer;

  constructor(
    private readonly rooms: RoomsService,
    private readonly content: ContentService,
    private readonly moderation: ModerationService,
    private readonly commentary: CommentaryService,
    private readonly metrics: MetricsService,
  ) {}

  // ── connection lifecycle ────────────────────────────────────────────────

  /** Phase timers change rooms without any socket asking: broadcast those too. */
  afterInit(): void {
    this.rooms.onRoomChanged((result) => this.publish(result));
  }

  /**
   * When the SERVER is going away (deploy, restart), every socket disconnects at once.
   * Those players haven't left: they'll reconnect and rejoin in a second. So we don't
   * mark them offline in Redis (and Redis may already be closing anyway).
   */
  beforeApplicationShutdown(): void {
    this.shuttingDown = true;
  }

  handleConnection(): void {
    this.metrics.socketConnected();
  }

  handleDisconnect(socket: AppSocket): void {
    this.metrics.socketDisconnected();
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
      const again = await this.replay(socket, (r) => r.via === 'room:create');
      if (again?.receipt.via === 'room:create') {
        return { hostToken: again.receipt.hostToken, room: again.room };
      }
      this.requireNoSession(socket);
      const { state, hostToken } = await this.rooms.createRoom(socket.id);
      await this.attach(socket, { roomCode: state.code, role: 'host' });
      this.receipts.set(socket, { via: 'room:create', roomCode: state.code, hostToken });
      this.logger.log(`room ${state.code} created`);
      return { hostToken, room: view(state) };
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
      // A reloaded host screen gets the AI host's last line back.
      const line = await this.commentary.latest(roomCode);
      if (line) socket.emit('commentary:line', line);
      return view(result.state);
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
      const { roomCode, nickname, character } = parsePayload(joinRoomPayloadSchema, body);
      const again = await this.replay(
        socket,
        (r) => r.via === 'room:join' && r.roomCode === roomCode,
      );
      if (again) return seatOf(again);
      this.requireNoSession(socket);
      return this.joinAsPlayer(socket, 'room:join', roomCode, nickname, character);
    });
  }

  /** «سهرة بلا تلفزيون»: a room with no host screen, and this phone sits in it first (so it's the VIP). */
  @SubscribeMessage(clientEvent('room:create-phones'))
  createPhonesRoom(
    @ConnectedSocket() socket: AppSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack<JoinRoomResult>> {
    return this.handle(async () => {
      const { nickname, character } = parsePayload(createPhonesRoomPayloadSchema, body);
      const again = await this.replay(socket, (r) => r.via === 'room:create-phones');
      if (again) return seatOf(again);
      this.requireNoSession(socket);
      // Nobody gets the host token: the room has no host screen to rejoin.
      const { state } = await this.rooms.createRoom(null, 'PHONES');
      this.logger.log(`room ${state.code} created (phones only)`);
      return this.joinAsPlayer(socket, 'room:create-phones', state.code, nickname, character);
    });
  }

  private async joinAsPlayer(
    socket: AppSocket,
    via: 'room:join' | 'room:create-phones',
    roomCode: string,
    nickname: string,
    character: number | undefined,
  ): Promise<JoinRoomResult> {
    const playerId = randomUUID();
    const playerToken = newSessionToken();
    const result = this.expectOk(
      await this.rooms.dispatch(roomCode, {
        type: 'PLAYER_JOINED',
        playerId,
        nickname,
        tokenHash: hashSessionToken(playerToken),
        socketId: socket.id,
        character,
      }),
    );
    // Join the channel BEFORE broadcasting, so the new player gets the snapshot too.
    await this.attach(socket, { roomCode, role: 'player', playerId });
    this.receipts.set(socket, { via, roomCode, playerId, playerToken });
    this.publish(result);
    return { playerId, playerToken, room: view(result.state) };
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
      // publish() skips unchanged rooms, but a rejoining phone always needs its private view.
      socket.emit('me:state', toMeView(result.state, playerId));
      return view(result.state);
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

  @SubscribeMessage(clientEvent('player:character'))
  pickCharacter(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      const { character } = parsePayload(characterPickPayloadSchema, body);
      const session = this.requireSession(socket);
      if (session.role !== 'player')
        throw new IntentError('NOT_ALLOWED', 'Only players have a character');
      await this.run(session.roomCode, {
        type: 'CHARACTER_PICKED',
        playerId: session.playerId,
        character,
      });
      return null;
    });
  }

  @SubscribeMessage(clientEvent('answer:submit'))
  submitAnswer(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      const { promptId, text } = parsePayload(answerSubmitPayloadSchema, body);
      const session = this.requirePlayer(socket);
      // Before the reducer: a blocked answer is never stored, so the player can retry.
      if (!this.moderation.isAnswerAllowed(text)) {
        throw new IntentError('ANSWER_BLOCKED', 'Answer blocked by the word filter');
      }
      await this.run(session.roomCode, {
        type: 'ANSWER_SUBMITTED',
        playerId: session.playerId,
        promptId,
        text,
      });
      return null;
    });
  }

  @SubscribeMessage(clientEvent('category:pick'))
  pickCategory(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      const { category } = parsePayload(categoryPickPayloadSchema, body);
      const session = this.requirePlayer(socket);
      await this.run(session.roomCode, {
        type: 'CATEGORY_PICKED',
        playerId: session.playerId,
        category,
      });
      return null;
    });
  }

  @SubscribeMessage(clientEvent('fact:submit'))
  submitFact(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      const { text, hidden, fake } = parsePayload(factSubmitPayloadSchema, body);
      const session = this.requirePlayer(socket);
      // All of it ends up on the TV (the sentence, the answer, the lie).
      if (![text, hidden, fake].every((part) => this.moderation.isAnswerAllowed(part))) {
        throw new IntentError('ANSWER_BLOCKED', 'Fact blocked by the word filter');
      }
      await this.run(session.roomCode, {
        type: 'FACT_SUBMITTED',
        playerId: session.playerId,
        text,
        hidden,
        fake,
      });
      return null;
    });
  }

  @SubscribeMessage(clientEvent('vote:cast'))
  castVote(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      const { answerId, bet } = parsePayload(voteCastPayloadSchema, body);
      const session = this.requirePlayer(socket);
      await this.run(session.roomCode, {
        type: 'VOTE_CAST',
        playerId: session.playerId,
        answerId,
        ...(bet ? { bet } : {}),
      });
      return null;
    });
  }

  @SubscribeMessage(clientEvent('mafia:ready'))
  mafiaReady(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      parsePayload(emptyPayloadSchema, body);
      const session = this.requirePlayer(socket);
      await this.run(session.roomCode, { type: 'MAFIA_READY', playerId: session.playerId });
      return null;
    });
  }

  @SubscribeMessage(clientEvent('mafia:night'))
  mafiaNight(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      const { targetId } = parsePayload(mafiaNightPayloadSchema, body);
      const session = this.requirePlayer(socket);
      await this.run(session.roomCode, {
        type: 'MAFIA_NIGHT_PICK',
        playerId: session.playerId,
        targetId,
      });
      return null;
    });
  }

  @SubscribeMessage(clientEvent('mafia:vote'))
  mafiaVote(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      const { targetId } = parsePayload(mafiaVotePayloadSchema, body);
      const session = this.requirePlayer(socket);
      await this.run(session.roomCode, {
        type: 'MAFIA_VOTE_CAST',
        playerId: session.playerId,
        targetId,
      });
      return null;
    });
  }

  // ── host or VIP ─────────────────────────────────────────────────────────

  @SubscribeMessage(clientEvent('game:start'))
  start(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      parsePayload(emptyPayloadSchema, body);
      const session = this.requireSession(socket);
      const actor = actorOf(session);
      // The reducer can't roll dice (it's pure), so the shell picks the seed.
      const seed = randomInt(0x7fffffff);
      const result = await this.run(session.roomCode, async (state): Promise<RoomEvent> =>
        state.mode === 'MAFIA'
          ? { type: 'MAFIA_STARTED', actor, seed }
          : {
              type: 'GAME_STARTED',
              actor,
              seed,
              // Reads a ready-made pack (or the static one): never waits on a model.
              pack: await this.content.packForGame(state.theme, state.usedPackIds),
              trivia: await this.content.triviaForGame(state.usedPackIds),
            },
      );
      this.metrics.gameStarted();
      const game = result.state.game;
      this.logger.log(
        !game
          ? `room ${session.roomCode} started Mafia with ${result.state.players.length} players`
          : game.facts
            ? `room ${session.roomCode} started «مين الكذّاب؟» «عن الشلّة»: writing facts`
            : result.state.mode === 'LIAR'
              ? `room ${session.roomCode} started «مين الكذّاب؟» with ${game.triviaSource} trivia "${game.triviaTitle}"`
              : `room ${session.roomCode} started with ${game.packSource} pack "${game.packTitle}"`,
      );
      return null;
    });
  }

  @SubscribeMessage(clientEvent('room:theme'))
  selectTheme(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      const { theme } = parsePayload(roomThemePayloadSchema, body);
      const session = this.requireSession(socket);
      await this.run(session.roomCode, { type: 'THEME_SELECTED', actor: actorOf(session), theme });
      // Start writing packs for this theme now, while people are still joining.
      this.content.prepare(theme);
      return null;
    });
  }

  @SubscribeMessage(clientEvent('room:mode'))
  selectMode(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      const { mode } = parsePayload(roomModePayloadSchema, body);
      const session = this.requireSession(socket);
      await this.run(session.roomCode, { type: 'MODE_SELECTED', actor: actorOf(session), mode });
      return null;
    });
  }

  @SubscribeMessage(clientEvent('room:liar-source'))
  selectLiarSource(
    @ConnectedSocket() socket: AppSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack> {
    return this.handle(async () => {
      const { source } = parsePayload(roomLiarSourcePayloadSchema, body);
      const session = this.requireSession(socket);
      await this.run(session.roomCode, {
        type: 'LIAR_SOURCE_SELECTED',
        actor: actorOf(session),
        source,
      });
      return null;
    });
  }

  @SubscribeMessage(clientEvent('mafia:skip'))
  skipDiscussion(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      parsePayload(emptyPayloadSchema, body);
      const session = this.requireSession(socket);
      await this.run(session.roomCode, {
        type: 'MAFIA_DISCUSSION_SKIPPED',
        actor: actorOf(session),
      });
      return null;
    });
  }

  @SubscribeMessage(clientEvent('game:restart'))
  restart(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<Ack> {
    return this.handle(async () => {
      parsePayload(emptyPayloadSchema, body);
      const session = this.requireSession(socket);
      await this.run(session.roomCode, { type: 'GAME_RESTARTED', actor: actorOf(session) });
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

  private expectOk(result: DispatchResult): DispatchSuccess {
    if (!result.ok) throw new IntentError(result.error.code, result.error.message);
    return result;
  }

  /** dispatch + expectOk + publish: the common shape of a simple intent. */
  private async run(
    roomCode: string,
    event: RoomEvent | ((state: RoomState) => Promise<RoomEvent>),
  ): Promise<DispatchSuccess> {
    const result = this.expectOk(await this.rooms.dispatch(roomCode, event));
    this.publish(result);
    return result;
  }

  /**
   * Carry out effects, then broadcast the new snapshot to everyone in the room,
   * plus each player's private view to that player's socket only.
   */
  private publish(result: DispatchSuccess): void {
    // Effects first: a kicked socket leaves the channel before the broadcast.
    result.effects.forEach((effect) => this.runEffect(effect, result.state.code));
    if (!result.changed) return;
    const { state } = result;
    this.server.to(channel(state.code)).emit('room:state', view(state));
    for (const player of state.players) {
      // Every socket is automatically in a Socket.IO room named after its own id.
      if (player.socketId)
        this.server.to(player.socketId).emit('me:state', toMeView(state, player.id));
    }
  }

  private runEffect(effect: RoomEffect, roomCode: string): void {
    switch (effect.type) {
      case 'COMMENTARY': {
        // Runs alongside the game: phases keep their timers, whatever the model does.
        void this.commentary
          .speak(roomCode, effect.facts, (line) =>
            this.server.to(channel(roomCode)).emit('commentary:line', line),
          )
          .then((line) => this.metrics.hostLine(line.source))
          .catch((err: unknown) => this.logger.error('host line failed', err));
        return;
      }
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
    this.receipts.delete(socket);
    await socket.leave(channel(session.roomCode));
  }

  private requireSession(socket: AppSocket): SocketSession {
    const session = socket.data.session;
    if (!session) throw new IntentError('NOT_IN_ROOM', 'Join or create a room first');
    return session;
  }

  private requirePlayer(socket: AppSocket): Extract<SocketSession, { role: 'player' }> {
    const session = this.requireSession(socket);
    if (session.role !== 'player') throw new IntentError('NOT_ALLOWED', 'Players only');
    return session;
  }

  /**
   * The seat this socket already got from the same request, if it still sits
   * in it: answering a retry with it makes create/join safe to repeat.
   */
  private async replay(
    socket: AppSocket,
    sameRequest: (receipt: SeatReceipt) => boolean,
  ): Promise<{ receipt: SeatReceipt; room: RoomView } | null> {
    const session = socket.data.session;
    const receipt = this.receipts.get(socket);
    if (!session || !receipt || session.roomCode !== receipt.roomCode || !sameRequest(receipt)) {
      return null;
    }
    const sameSeat =
      receipt.via === 'room:create'
        ? session.role === 'host'
        : session.role === 'player' && session.playerId === receipt.playerId;
    if (!sameSeat) return null;
    const state = await this.rooms.snapshot(receipt.roomCode);
    return state ? { receipt, room: view(state) } : null;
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

/** Snapshot for clients, stamped with the server clock so they can run accurate countdowns. */
/**
 * What a socket was handed when it took a seat. If the reply got lost (the
 * client timed out while the server was slow), the client asks again: it gets
 * this same seat back instead of ALREADY_IN_ROOM.
 */
type SeatReceipt =
  | { via: 'room:create'; roomCode: string; hostToken: string }
  | {
      via: 'room:join' | 'room:create-phones';
      roomCode: string;
      playerId: string;
      playerToken: string;
    };

function seatOf(again: { receipt: SeatReceipt; room: RoomView }): JoinRoomResult {
  const { receipt, room } = again;
  if (receipt.via === 'room:create') throw new IntentError('ALREADY_IN_ROOM', 'Already in a room');
  return { playerId: receipt.playerId, playerToken: receipt.playerToken, room };
}

function view(state: RoomState) {
  return toRoomView(state, Date.now());
}

function actorOf(session: SocketSession): Actor {
  return session.role === 'host'
    ? { role: 'host' }
    : { role: 'player', playerId: session.playerId };
}
