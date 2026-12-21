import { createHash } from "node:crypto";
import {
  FieldPath,
  FieldValue,
  DocumentSnapshot,
} from "firebase-admin/firestore";
import { store } from "../../core/config";
import { HttpError } from "../../core/http";
import { newer, encode, Position } from "./order";
import { fromStore, storedMessage, storedPosition } from "./schema";
const chat = (id: number) => store.collection("chats").doc(String(id));
const messages = (id: number) => chat(id).collection("messages");
function readDocument(snapshot: DocumentSnapshot | undefined) {
  if (!snapshot?.exists) throw new HttpError("MESSAGE_NOT_FOUND");
  return fromStore(storedMessage, snapshot.data());
}
export async function send(
  chatId: number,
  senderId: number,
  text: string,
  key?: string,
) {
  const collection = messages(chatId);
  const ref = key
    ? collection.doc(
        createHash("sha256")
          .update(senderId + ":" + key)
          .digest("hex"),
      )
    : collection.doc();
  // Create-only writes avoid a read on the common path and arbitrate concurrent retries.
  try {
    const result = await ref.create({
      senderId,
      text,
      createdAt: FieldValue.serverTimestamp(),
    });
    return {
      messageId: ref.id,
      createdAt: result.writeTime.toDate().toISOString(),
      replayed: false,
    };
  } catch (error) {
    if (
      !key ||
      !(error instanceof Error) ||
      !("code" in error) ||
      error.code !== 6
    )
      throw error;
    const snapshot = await ref.get();
    const existing = readDocument(snapshot);
    if (existing.deletedAt) throw new HttpError("MESSAGE_DELETED");
    const original = snapshot.get("originalDigest");
    if (
      existing.senderId !== senderId ||
      (original ? original !== digest(text) : existing.text !== text)
    )
      throw new HttpError("IDEMPOTENCY_CONFLICT");
    return {
      messageId: ref.id,
      createdAt: existing.createdAt.toDate().toISOString(),
      replayed: true,
    };
  }
}
export async function page(chatId: number, limit: number, position?: Position) {
  let query = messages(chatId)
    .orderBy("createdAt", "desc")
    .orderBy(FieldPath.documentId(), "desc");
  if (position) query = query.startAfter(position.createdAt, position.id);
  const snapshot = await query.limit(limit + 1).get();
  const rows = snapshot.docs
    .slice(0, limit)
    .map((doc) => ({ ...readDocument(doc), id: doc.id }));
  const oldest = rows.at(-1);
  return {
    nextCursor: oldest && snapshot.size > limit ? encode(oldest) : null,
    messages: rows.reverse().map((row) => ({
      ...row,
      ...(row.receipts
        ? {
            receipts: Object.fromEntries(
              Object.entries(row.receipts).map(([user, at]) => [
                user,
                at.toDate().toISOString(),
              ]),
            ),
          }
        : {}),
      editedAt: row.editedAt?.toDate().toISOString(),
      deletedAt: row.deletedAt?.toDate().toISOString(),
      createdAt: row.createdAt.toDate().toISOString(),
      readAt: row.readAt?.toDate().toISOString() ?? null,
    })),
  };
}
export async function markRead(
  chatId: number,
  id: string,
  userId: number,
  isGroup: boolean,
) {
  const ref = messages(chatId).doc(id);
  await store.runTransaction(async (tx) => {
    const message = readDocument(await tx.get(ref));
    if (message.deletedAt) throw new HttpError("MESSAGE_DELETED");
    if (message.senderId === userId) throw new HttpError("SELF_READ");
    if (isGroup) {
      if (!message.receipts?.[userId])
        tx.update(
          ref,
          new FieldPath("receipts", String(userId)),
          FieldValue.serverTimestamp(),
        );
      return;
    }
    if (!message.readAt)
      tx.update(ref, { readAt: FieldValue.serverTimestamp(), readBy: userId });
  });
}
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
export async function modify(
  chatId: number,
  id: string,
  actor: number,
  text?: string,
) {
  const ref = messages(chatId).doc(id);
  await store.runTransaction(async (tx) => {
    const message = readDocument(await tx.get(ref));
    if (message.senderId !== actor) throw new HttpError("ACCESS_DENIED");
    if (message.deletedAt) {
      if (text !== undefined) throw new HttpError("MESSAGE_DELETED");
      return;
    }
    if (text === undefined) {
      // Replace the document to discard content, receipt data and any retry digest.
      tx.set(ref, {
        senderId: actor,
        text: "",
        createdAt: message.createdAt,
        deletedAt: FieldValue.serverTimestamp(),
      });
    } else if (text !== message.text) {
      tx.update(ref, {
        text,
        editedAt: FieldValue.serverTimestamp(),
        ...(!message.editedAt && id.length === 64
          ? { originalDigest: digest(message.text) }
          : {}),
      });
    }
  });
}
export async function advance(chatId: number, id: string, userId: number) {
  const ref = chat(chatId).collection("lastSeen").doc(String(userId));
  await store.runTransaction(async (tx) => {
    const [target, current] = await tx.getAll(messages(chatId).doc(id), ref);
    const { createdAt } = readDocument(target);
    const previous = current?.exists
      ? fromStore(storedPosition, current.data())
      : undefined;
    if (
      !previous ||
      newer(
        { createdAt, id },
        { createdAt: previous.createdAt, id: previous.messageId },
      )
    ) {
      tx.set(ref, {
        messageId: id,
        createdAt,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  });
}
