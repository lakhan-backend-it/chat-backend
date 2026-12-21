import { Router } from "express";
import { z } from "zod";
import { resolveUser } from "../../core/auth";
import { db } from "../../core/config";
import { HttpError, id, pathId } from "../../core/http";

export const groups = Router();
const maxMembers = 100;
const name = z.string().trim().min(1).max(100);
const createSchema = z
  .object({ name, memberIds: z.array(id).min(1).max(maxMembers) })
  .strict();
const renameSchema = z.object({ name }).strict();
const addSchema = z.object({ userId: id }).strict();

groups.post("/chat/group", async (req, res) => {
  const body = createSchema.parse(req.body);
  const ownerId = await resolveUser(req.identity);
  const ids = [...new Set([ownerId, ...body.memberIds])];
  if (ids.length < 2) throw new HttpError("INVALID_REQUEST");
  if (ids.length > maxMembers) throw new HttpError("GROUP_FULL");
  const group = await db.$transaction(async (tx) => {
    if ((await tx.user.count({ where: { id: { in: ids } } })) !== ids.length)
      throw new HttpError("USER_NOT_FOUND");
    return tx.chat.create({
      data: {
        name: body.name,
        ownerId,
        members: { createMany: { data: ids.map((userId) => ({ userId })) } },
      },
      select: { id: true },
    });
  });
  res.status(201).json({ chatId: group.id });
});
groups.patch("/chat/:chatId/group", async (req, res) => {
  const chatId = pathId.parse(req.params.chatId);
  const { name } = renameSchema.parse(req.body);
  const ownerId = await resolveUser(req.identity);
  const result = await db.chat.updateMany({
    where: { id: chatId, ownerId },
    data: { name },
  });
  if (!result.count) throw new HttpError("ACCESS_DENIED");
  res.sendStatus(204);
});

async function changeMember(
  chatId: number,
  actor: number,
  userId: number,
  action: "add" | "remove",
) {
  await db.$transaction(async (tx) => {
    // Serialize membership changes so concurrent additions cannot exceed the cap.
    const [group] = await tx.$queryRaw<{ ownerId: number }[]>`
 SELECT "ownerId" FROM "Chat" WHERE id=${chatId} AND "ownerId" IS NOT NULL FOR UPDATE`;
    if (
      !group ||
      (actor !== group.ownerId && !(action === "remove" && actor === userId))
    )
      throw new HttpError("ACCESS_DENIED");
    if (action === "remove") {
      if (userId === group.ownerId) throw new HttpError("OWNER_CANNOT_LEAVE");
      await tx.chatMember.deleteMany({ where: { chatId, userId } });
      return;
    }
    if (
      await tx.chatMember.findUnique({
        where: { chatId_userId: { chatId, userId } },
      })
    )
      return;
    if ((await tx.chatMember.count({ where: { chatId } })) >= maxMembers)
      throw new HttpError("GROUP_FULL");
    if (
      !(await tx.user.findUnique({
        where: { id: userId },
        select: { id: true },
      }))
    )
      throw new HttpError("USER_NOT_FOUND");
    await tx.chatMember.create({ data: { chatId, userId } });
  });
}
groups.post("/chat/:chatId/members", async (req, res) => {
  const { userId } = addSchema.parse(req.body);
  await changeMember(
    pathId.parse(req.params.chatId),
    await resolveUser(req.identity),
    userId,
    "add",
  );
  res.sendStatus(204);
});
groups.delete("/chat/:chatId/members/:userId", async (req, res) => {
  const userId = pathId.parse(req.params.userId);
  await changeMember(
    pathId.parse(req.params.chatId),
    await resolveUser(req.identity),
    userId,
    "remove",
  );
  res.sendStatus(204);
});
