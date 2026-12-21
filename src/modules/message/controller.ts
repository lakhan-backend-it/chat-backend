import { RequestHandler, Request } from "express";
import { pathId, messageId, own } from "../../core/http";
import { requireMember } from "../chat/service";
import {
  sendSchema,
  pageSchema,
  readerSchema,
  seenSchema,
  editSchema,
} from "./schema";
import { decode } from "./order";
import { send, page, markRead, advance, modify } from "./service";
async function authorize(req: Request, claimed?: number) {
  const chatId = pathId.parse(req.params.chatId);
  const { id: actor, isGroup } = await requireMember(chatId, req.identity);
  if (claimed !== undefined) own(actor, claimed);
  return { actor, chatId, isGroup };
}
export const create: RequestHandler = async (req, res) => {
  const body = sendSchema.parse(req.body);
  const { actor, chatId } = await authorize(req, body.senderId);
  const { replayed, ...result } = await send(
    chatId,
    actor,
    body.text,
    body.clientMessageId,
  );
  res.status(replayed ? 200 : 201).json(result);
};
export const list: RequestHandler = async (req, res) => {
  const { limit, cursor } = pageSchema.parse(req.query);
  const position = cursor ? decode(cursor) : undefined;
  const { chatId } = await authorize(req);
  res.json(await page(chatId, limit ?? 50, position));
};
export const read: RequestHandler = async (req, res) => {
  const { userId } = readerSchema.parse(req.body);
  const id = messageId.parse(req.params.messageId);
  const { actor, chatId, isGroup } = await authorize(req, userId);
  await markRead(chatId, id, actor, isGroup);
  res.sendStatus(204);
};
export const change: RequestHandler = async (req, res) => {
  const id = messageId.parse(req.params.messageId);
  const text =
    req.method === "DELETE" ? undefined : editSchema.parse(req.body).text;
  const { actor, chatId } = await authorize(req);
  await modify(chatId, id, actor, text);
  res.sendStatus(204);
};
export const seen: RequestHandler = async (req, res) => {
  const { userId, messageId } = seenSchema.parse(req.body);
  const { actor, chatId } = await authorize(req, userId);
  await advance(chatId, messageId, actor);
  res.sendStatus(204);
};
