import "dotenv/config";
import { z } from "zod";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { PrismaClient } from "@prisma/client";
import pino from "pino";

export const env = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.string().url(),
    FIREBASE_PROJECT_ID: z.string().min(1),
    DEMO_MODE: z.enum(["true", "false"]).default("false"),
  })
  .parse(process.env);
export const demo = env.DEMO_MODE === "true";
if (
  process.env.NODE_ENV === "production" &&
  (process.env.FIREBASE_AUTH_EMULATOR_HOST ||
    process.env.FIRESTORE_EMULATOR_HOST)
)
  throw Error("Emulators are disabled in production");
if (
  demo &&
  (process.env.NODE_ENV === "production" ||
    !env.FIREBASE_PROJECT_ID.startsWith("demo-") ||
    !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? ""))
)
  throw Error("Demo requires local Firestore emulator and demo project");
export const db = new PrismaClient();
export const store = getFirestore(
  initializeApp({ projectId: env.FIREBASE_PROJECT_ID }),
);
export const log = pino({ level: process.env.LOG_LEVEL ?? "info" });
