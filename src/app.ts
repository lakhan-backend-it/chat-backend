import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { authenticate } from "./core/auth";
import { requestLog, handleError } from "./core/middleware";
import { HttpError } from "./core/http";
import { chats } from "./modules/chat/routes";
import { messages } from "./modules/message/routes";
export const app = express();
app.disable("x-powered-by");
app.use(helmet(), requestLog);
app.get("/health", (_req, res) => res.json({ ok: true }));
app.use(
  rateLimit({
    windowMs: 60000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError("RATE_LIMITED")),
  }),
);
app.use(express.json({ limit: "32kb" }), authenticate);
app.use(chats);
app.use("/chat/:chatId", messages);
app.use((_req, _res, next) => next(new HttpError("ROUTE_NOT_FOUND")));
app.use(handleError);
