import { RequestHandler } from "express";
import { getAuth } from "firebase-admin/auth";
import { db, demo } from "./config";
import { HttpError, pathId } from "./http";
export type Identity = { uid: string } | { id: number };
declare global {
  namespace Express {
    interface Request {
      identity: Identity;
    }
  }
}
export const authenticate: RequestHandler = async (req, _res, next) => {
  if (demo) {
    const result = pathId.safeParse(req.get("x-user-id"));
    if (!result.success) throw new HttpError("AUTH_REQUIRED");
    req.identity = { id: result.data };
  } else {
    const token = req.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) throw new HttpError("AUTH_REQUIRED");
    try {
      const { uid } = await getAuth().verifyIdToken(token);
      req.identity = { uid };
    } catch (error) {
      const code =
        error instanceof Error && "code" in error ? error.code : undefined;
      if (
        typeof code === "string" &&
        [
          "auth/argument-error",
          "auth/invalid-id-token",
          "auth/id-token-expired",
          "auth/id-token-revoked",
        ].includes(code)
      )
        throw new HttpError("AUTH_REQUIRED");
      throw new HttpError("DEPENDENCY_UNAVAILABLE");
    }
  }
  next();
};
export async function resolveUser(identity: Identity) {
  const user = await db.user.findUnique({
    where: identity,
    select: { id: true },
  });
  if (!user) throw new HttpError("USER_NOT_REGISTERED");
  return user.id;
}
