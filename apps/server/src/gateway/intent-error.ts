import type { AckErrorCode } from '@sahra/shared';
import type { z } from 'zod';

/** Thrown inside intent handlers; GameGateway turns it into `{ ok: false, error }`. */
export class IntentError extends Error {
  constructor(
    readonly code: AckErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Validate an untrusted payload or throw VALIDATION_ERROR. */
export function parsePayload<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new IntentError(
      'VALIDATION_ERROR',
      issue ? `${issue.path.join('.') || 'payload'}: ${issue.message}` : 'Invalid payload',
    );
  }
  return result.data;
}
