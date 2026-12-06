import { Logger } from '@nestjs/common';
import {
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { type Ack, fail, ok, pingPayloadSchema, type PongPayload } from '@sahra/shared';
import { type AppSocket, clientEvent } from './typed-events.js';

/**
 * No CORS config here on purpose: in dev, Vite proxies /socket.io to this server,
 * and in production nginx serves web + API from one origin. Same origin = no CORS.
 */
@WebSocketGateway()
export class GameGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(GameGateway.name);

  handleConnection(socket: AppSocket): void {
    this.logger.log(`connected ${socket.id}`);
  }

  handleDisconnect(socket: AppSocket): void {
    this.logger.log(`disconnected ${socket.id}`);
  }

  /**
   * Returning a value from a handler sends it as the Socket.IO acknowledgement,
   * i.e. the client's `emitWithAck('ping', ...)` promise resolves to it.
   * The body arrives as `unknown` because it's untrusted input: validate first.
   */
  @SubscribeMessage(clientEvent('ping'))
  handlePing(@MessageBody() body: unknown): Ack<PongPayload> {
    const parsed = pingPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return fail('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid payload');
    }
    return ok({ sentAt: parsed.data.sentAt, serverTime: Date.now() });
  }
}
