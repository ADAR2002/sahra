import { z } from 'zod';

// Payloads coming FROM clients get a zod schema: the server must never trust them.
// Payloads going TO clients are plain TS types: the server built them itself.

export const pingPayloadSchema = z.object({
  sentAt: z.number().int().nonnegative(),
});
export type PingPayload = z.infer<typeof pingPayloadSchema>;

export interface PongPayload {
  sentAt: number;
  serverTime: number;
}
