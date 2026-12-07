import { z } from 'zod';
import { NICKNAME_MAX_LENGTH, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './room.js';

// Payloads coming FROM clients get a zod schema: the server must never trust them.
// The client reuses the same schemas to validate forms before sending.
// Payloads going TO clients are plain TS types: the server built them itself.

export const pingPayloadSchema = z.object({
  sentAt: z.number().int().nonnegative(),
});
export type PingPayload = z.infer<typeof pingPayloadSchema>;

export interface PongPayload {
  sentAt: number;
  serverTime: number;
}

/** For intents that carry no data. Clients send `{}`. */
export const emptyPayloadSchema = z.object({}).strict();
export type EmptyPayload = z.infer<typeof emptyPayloadSchema>;

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`), 'Invalid room code');

/** Trims, collapses inner whitespace, then limits length in characters (not UTF-16 units). */
export const nicknameSchema = z
  .string()
  .transform((s) => s.trim().replace(/\s+/g, ' '))
  .refine((s) => s.length > 0, 'Nickname is required')
  .refine((s) => [...s].length <= NICKNAME_MAX_LENGTH, 'Nickname is too long');

const idSchema = z.uuid();
const tokenSchema = z.string().min(20).max(128);

export const joinRoomPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  nickname: nicknameSchema,
});
export type JoinRoomPayload = z.input<typeof joinRoomPayloadSchema>;

export const playerRejoinPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  playerId: idSchema,
  playerToken: tokenSchema,
});
export type PlayerRejoinPayload = z.input<typeof playerRejoinPayloadSchema>;

export const hostRejoinPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  hostToken: tokenSchema,
});
export type HostRejoinPayload = z.input<typeof hostRejoinPayloadSchema>;

export const kickPayloadSchema = z.object({ playerId: idSchema });
export type KickPayload = z.input<typeof kickPayloadSchema>;
