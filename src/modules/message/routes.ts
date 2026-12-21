import { Router } from "express";
import { create, list, read, seen, change } from "./controller";
export const messages = Router({ mergeParams: true });
messages.post("/message/send", create);
messages.get("/messages", list);
messages.post("/message/:messageId/read", read);
messages.post("/lastseen", seen);
messages.route("/message/:messageId").patch(change).delete(change);
