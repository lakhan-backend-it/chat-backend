import { RequestHandler } from "express";
import { resolveUser } from "../../core/auth";
import { pathId, HttpError, own } from "../../core/http";
import { directChat, listChats } from "./service";
import { createSchema, listSchema } from "./schema";
export const create: RequestHandler = async (req, res) => {
  const { userAId, userBId } = createSchema.parse(req.body);
  const actor = await resolveUser(req.identity);
  if (actor !== userAId && actor !== userBId)
    throw new HttpError("ACCESS_DENIED");
  res.json({ chatId: await directChat(userAId, userBId) });
};
export const list: RequestHandler = async (req, res) => {
  const userId = pathId.parse(req.params.userId);
  const { limit, cursor } = listSchema.parse(req.query);
  own(await resolveUser(req.identity), userId);
  res.json(await listChats(userId, limit ?? 50, cursor));
};
