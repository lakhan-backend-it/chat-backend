import { Prisma } from "@prisma/client";
import type { Identity } from "../../core/auth";
import { db } from "../../core/config";
import { HttpError } from "../../core/http";

// Resolve the authenticated user and membership in one parameterized statement.
export async function requireMember(chatId: number, identity: Identity) {
  const condition =
    "uid" in identity
      ? Prisma.sql`u.uid = ${identity.uid}`
      : Prisma.sql`u.id = ${identity.id}`;
  const [member] = await db.$queryRaw<{ id: number; isGroup: boolean }[]>`
 SELECT u.id, c."ownerId" IS NOT NULL AS "isGroup" FROM "User" u JOIN "ChatMember" m ON m."userId"=u.id
 JOIN "Chat" c ON c.id=m."chatId"
 WHERE m."chatId"=${chatId} AND ${condition}`;
  if (!member) throw new HttpError("ACCESS_DENIED");
  return member;
}
export async function directChat(a: number, b: number) {
  if (a === b) throw new HttpError("SELF_CHAT");
  const directKey = [Math.min(a, b), Math.max(a, b)].join("_");
  const existing = await db.chat.findUnique({
    where: { directKey },
    select: { id: true },
  });
  if (existing) return existing.id;
  return db.$transaction(async (tx) => {
    if ((await tx.user.count({ where: { id: { in: [a, b] } } })) !== 2)
      throw new HttpError("USER_NOT_FOUND");
    // Read the concurrent winner in a fresh statement after a conflict.
    const [created] = await tx.chat.createManyAndReturn({
      data: [{ directKey }],
      skipDuplicates: true,
      select: { id: true },
    });
    if (!created)
      return (
        await tx.chat.findUniqueOrThrow({
          where: { directKey },
          select: { id: true },
        })
      ).id;
    await tx.chatMember.createMany({
      data: [a, b].map((userId) => ({ chatId: created.id, userId })),
    });
    return created.id;
  });
}
export async function listChats(
  userId: number,
  limit: number,
  cursor?: number,
) {
  const rows = await db.chatMember.findMany({
    where: { userId, chatId: cursor ? { lt: cursor } : undefined },
    orderBy: { chatId: "desc" },
    take: limit + 1,
    select: {
      chatId: true,
      chat: {
        select: {
          name: true,
          ownerId: true,
          members: { select: { userId: true }, orderBy: { userId: "asc" } },
        },
      },
    },
  });
  const chats = rows.slice(0, limit).map(({ chatId, chat }) => ({
    chatId,
    ...(chat.ownerId !== null
      ? { type: "GROUP", name: chat.name, ownerId: chat.ownerId }
      : {}),
    memberIds: chat.members.map((m) => m.userId),
  }));
  return {
    chats,
    nextCursor: rows.length > limit ? chats.at(-1)?.chatId : null,
  };
}
