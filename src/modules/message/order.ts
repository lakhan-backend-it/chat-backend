import { Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { HttpError, messageId } from "../../core/http";
export type Position = { createdAt: Timestamp; id: string };
export function newer(a: Position, b: Position) {
  return a.createdAt.seconds !== b.createdAt.seconds
    ? a.createdAt.seconds > b.createdAt.seconds
    : a.createdAt.nanoseconds !== b.createdAt.nanoseconds
      ? a.createdAt.nanoseconds > b.createdAt.nanoseconds
      : a.id > b.id;
}
export function encode({ createdAt, id }: Position) {
  return Buffer.from(
    JSON.stringify([createdAt.seconds, createdAt.nanoseconds, id]),
  ).toString("base64url");
}
export function decode(cursor: string): Position {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) throw new HttpError("INVALID_CURSOR");
    const [s, n, id] = z
      .tuple([z.number().int(), z.number().int(), messageId])
      .parse(JSON.parse(Buffer.from(cursor, "base64url").toString()));
    return { createdAt: new Timestamp(s, n), id };
  } catch {
    throw new HttpError("INVALID_CURSOR");
  }
}
