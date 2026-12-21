import { z } from "zod";
import { Timestamp } from "firebase-admin/firestore";
import { id, limit, messageId } from "../../core/http";
export const sendSchema = z
  .object({
    senderId: id,
    text: z.string().trim().min(1).max(4000),
    clientMessageId: z.string().uuid().toLowerCase().optional(),
  })
  .strict();
export const pageSchema = z
  .object({ limit, cursor: z.string().min(1).max(256).optional() })
  .strict();
export const readerSchema = z.object({ userId: id }).strict();
export const editSchema = sendSchema.pick({ text: true });
export const seenSchema = readerSchema.extend({ messageId });
export const storedMessage = z.object({
  senderId: id,
  text: z.string(),
  createdAt: z.instanceof(Timestamp),
  readBy: id.optional(),
  readAt: z.instanceof(Timestamp).optional(),
  receipts: z.record(z.instanceof(Timestamp)).optional(),
  editedAt: z.instanceof(Timestamp).optional(),
  deletedAt: z.instanceof(Timestamp).optional(),
});
export const storedPosition = z.object({
  messageId,
  createdAt: z.instanceof(Timestamp),
});
// Storage failures must not be reported as client input errors.
export function fromStore<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw Error("Invalid Firestore document");
  return result.data;
}
