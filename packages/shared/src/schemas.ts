import { z } from 'zod';
import { CHARACTERS } from './characters.js';
import {
  ANSWER_MAX_LENGTH,
  NICKNAME_MAX_LENGTH,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from './room.js';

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

/** An index into CHARACTERS. */
export const characterSchema = z
  .number()
  .int()
  .min(0)
  .max(CHARACTERS.length - 1);
const tokenSchema = z.string().min(20).max(128);

export const joinRoomPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  nickname: nicknameSchema,
  /** The character this phone had last time; taken or missing → the first free one. */
  character: characterSchema.optional(),
});
export type JoinRoomPayload = z.input<typeof joinRoomPayloadSchema>;

/** «سهرة بلا تلفزيون»: a phone opens a room with no shared screen and joins it as its first player. */
export const createPhonesRoomPayloadSchema = z.object({
  nickname: nicknameSchema,
  character: characterSchema.optional(),
});
export type CreatePhonesRoomPayload = z.input<typeof createPhonesRoomPayloadSchema>;

/** Lobby: be someone else. */
export const characterPickPayloadSchema = z.object({ character: characterSchema });
export type CharacterPickPayload = z.input<typeof characterPickPayloadSchema>;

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

/** Game ids (prompts, answers) are short server-made strings, not uuids. */
const gameIdSchema = z.string().min(1).max(32);

export const answerTextSchema = z
  .string()
  .transform((s) => s.trim().replace(/\s+/g, ' '))
  .refine((s) => s.length > 0, 'Answer is required')
  .refine((s) => [...s].length <= ANSWER_MAX_LENGTH, 'Answer is too long');

export const answerSubmitPayloadSchema = z.object({
  promptId: gameIdSchema,
  text: answerTextSchema,
});
export type AnswerSubmitPayload = z.input<typeof answerSubmitPayloadSchema>;

/** «مين الكذّاب؟»: what a player may bet on finding the truth in the game's last question. */
export const LIAR_BETS = [300, 600, 1000] as const;

export const voteCastPayloadSchema = z.object({
  answerId: gameIdSchema,
  /** Only in a question that takes bets; 0 or missing = no bet. */
  bet: z.number().int().min(0).max(1_000_000).optional(),
});
export type VoteCastPayload = z.input<typeof voteCastPayloadSchema>;
