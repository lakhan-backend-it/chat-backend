import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import request from "supertest";
import { app } from "../src/app";
import { db, store, demo } from "../src/core/config";
async function run() {
  assert.ok(demo, "Use a dedicated demo environment");
  const api = request(app);
  const user = () =>
    db.user.create({ data: { name: "Load test", uid: randomUUID() } });
  const [a, b] = await Promise.all([user(), user()]);
  const headers = { "x-user-id": String(a.id) };
  const chat = await api
    .post("/chat/create")
    .set(headers)
    .send({ userAId: a.id, userBId: b.id })
    .expect(200);
  const base = "/chat/" + chat.body.chatId;
  const send = () =>
    api
      .post(base + "/message/send")
      .set(headers)
      .send({ senderId: a.id, text: "local test" })
      .expect(201);
  const read = () =>
    api
      .get(base + "/messages?limit=20")
      .set(headers)
      .expect(200);
  await send();
  await read();
  const samples: number[] = [];
  const start = performance.now();
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      for (let i = 0; i < 10; i++) {
        const then = performance.now();
        if (i % 2 === 0) await send();
        else await read();
        samples.push(performance.now() - then);
      }
    }),
  );
  const elapsed = performance.now() - start;
  samples.sort((a, b) => a - b);
  console.log({
    requests: samples.length,
    requestsPerSecond: Math.round((samples.length * 1000) / elapsed),
    p50Ms: Math.round(samples[49]!),
    p95Ms: Math.round(samples[94]!),
  });
}
run().finally(async () => {
  await db.$disconnect();
  await store.terminate();
});
