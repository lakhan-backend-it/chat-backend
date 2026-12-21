import { z } from "zod";
const errors = {
  INVALID_REQUEST: 400,
  INVALID_CURSOR: 400,
  SELF_CHAT: 400,
  SELF_READ: 400,
  OWNER_CANNOT_LEAVE: 409,
  GROUP_FULL: 409,
  MESSAGE_DELETED: 410,
  AUTH_REQUIRED: 401,
  USER_MISMATCH: 403,
  ACCESS_DENIED: 403,
  USER_NOT_REGISTERED: 403,
  USER_NOT_FOUND: 404,
  MESSAGE_NOT_FOUND: 404,
  ROUTE_NOT_FOUND: 404,
  IDEMPOTENCY_CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA: 415,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  DEPENDENCY_UNAVAILABLE: 503,
} as const;
export class HttpError extends Error {
  readonly status: number;
  constructor(public readonly code: keyof typeof errors) {
    super(code);
    this.status = errors[code];
  }
}
export const id = z.number().int().positive().max(2147483647);
export const pathId = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .transform(Number)
  .pipe(id);
export const limit = pathId.pipe(z.number().max(100)).optional();
export const messageId = z.string().regex(/^(?:[A-Za-z0-9]{20}|[a-f0-9]{64})$/);
export function own(actor: number, claimed: number) {
  if (actor !== claimed) throw new HttpError("USER_MISMATCH");
}
