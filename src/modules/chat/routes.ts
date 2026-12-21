import { Router } from "express";
import { create, list } from "./controller";
import { groups } from "./groups";
export const chats = Router();
chats.use(groups);
chats.post("/chat/create", create);
chats.get("/user/:userId/chats", list);
