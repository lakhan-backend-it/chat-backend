import { z } from "zod";
import { id, pathId, limit } from "../../core/http";
export const createSchema = z.object({ userAId: id, userBId: id }).strict();
export const listSchema = z
  .object({ limit, cursor: pathId.optional() })
  .strict();
