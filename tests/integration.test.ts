import test, { after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { app } from "../src/app";
import { db, store, demo } from "../src/core/config";
import { randomUUID } from "node:crypto";

after(async () => {
  await db.$disconnect();
  await store.terminate();
});
test("direct chat lifecycle", async () => {
  assert.ok(demo, "Use a dedicated demo database");
  const api = request(app);
  const createUser = () =>
    db.user.create({ data: { name: "Test", uid: randomUUID() } });
  const [a, b, c] = await Promise.all([
    createUser(),
    createUser(),
    createUser(),
  ]);
  const post = (url: string, user = a) =>
    api.post(url).set("x-user-id", String(user.id));
  await api.get("/user/1/chats").expect(401);
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      post("/chat/create")
        .send({ userAId: i % 2 ? a.id : b.id, userBId: i % 2 ? b.id : a.id })
        .expect(200),
    ),
  );
  const ids = new Set(results.map((r) => Number(r.body.chatId)));
  assert.equal(ids.size, 1);
  const chatId = [...ids][0]!;
  const base = "/chat/" + chatId;
  const list = await api
    .get("/user/" + a.id + "/chats")
    .set("x-user-id", String(a.id))
    .expect(200);
  assert.deepEqual(list.body.chats, [
    { chatId, memberIds: [a.id, b.id].sort((x, y) => x - y) },
  ]);
  const get = (user = a) =>
    api.get(base + "/messages").set("x-user-id", String(user.id));
  await get(c).expect(403);
  await get().query({ limit: 101 }).expect(400);
  await post(base + "/message/send")
    .send({ senderId: b.id, text: "spoof" })
    .expect(403);
  const send = async (text: string) =>
    (
      await post(base + "/message/send")
        .send({ senderId: a.id, text })
        .expect(201)
    ).body.messageId as string;
  const first = await send("first");
  const last = await send("second");
  const latest = await get().query({ limit: 1 }).expect(200);
  assert.equal(latest.body.messages[0].id, last);
  const older = await get()
    .query({ limit: 1, cursor: latest.body.nextCursor })
    .expect(200);
  assert.equal(older.body.messages[0].id, first);
  const read = () =>
    post(base + "/message/" + first + "/read", b)
      .send({ userId: b.id })
      .expect(204);
  await read();
  const timestamp = (await get()).body.messages[0].readAt;
  assert.ok(timestamp);
  await read();
  assert.equal((await get()).body.messages[0].readAt, timestamp);
  for (const messageId of [last, first])
    await post(base + "/lastseen", b)
      .send({ userId: b.id, messageId })
      .expect(204);
  assert.equal(
    (await store.doc("chats/" + chatId + "/lastSeen/" + b.id).get()).get(
      "messageId",
    ),
    last,
  );
});
import { requireMember } from "../src/modules/chat/service";
test("membership, cursor boundaries, concurrent retries and errors", async () => {
  assert.ok(demo);
  const api = request(app);
  const user = () =>
    db.user.create({ data: { name: "Retry test", uid: randomUUID() } });
  const [a, b, c] = await Promise.all([user(), user(), user()]);
  const post = (path: string) => api.post(path).set("x-user-id", String(a.id));
  const create = (id: number) =>
    post("/chat/create").send({ userAId: a.id, userBId: id });
  await create(a.id).expect(400);
  const first = (await create(b.id).expect(200)).body.chatId;
  const second = (await create(c.id).expect(200)).body.chatId;
  assert.deepEqual(await requireMember(first, { uid: a.uid }), {
    id: a.id,
    isGroup: false,
  });
  await assert.rejects(requireMember(first, { uid: c.uid }), /ACCESS_DENIED/);
  const list = () =>
    api.get("/user/" + a.id + "/chats").set("x-user-id", String(a.id));
  const latest = await list().query({ limit: 1 }).expect(200);
  assert.equal(latest.body.nextCursor, second);
  const older = await list().query({ limit: 1, cursor: second }).expect(200);
  assert.equal(older.body.chats[0].chatId, first);
  assert.equal(older.body.nextCursor, null);
  const base = "/chat/" + first;
  const key = randomUUID();
  const send = (text: string) =>
    post(base + "/message/send").send({
      senderId: a.id,
      text,
      clientMessageId: key,
    });
  const responses = await Promise.all(
    Array.from({ length: 6 }, () => send("retry")),
  );
  assert.deepEqual(
    responses.map((r) => r.status).sort(),
    [200, 200, 200, 200, 200, 201],
  );
  assert.equal(new Set(responses.map((r) => r.body.messageId)).size, 1);
  const conflict = await send("different").expect(409);
  assert.equal(conflict.body.error, "IDEMPOTENCY_CONFLICT");
  assert.equal(conflict.headers["x-request-id"], conflict.body.requestId);
  const mid = responses[0]!.body.messageId;
  await post(base + "/message/" + mid + "/read")
    .send({ userId: a.id })
    .expect(400);
  await post("/chat/" + second + "/lastseen")
    .send({ messageId: mid, userId: a.id })
    .expect(404);
  const get = () => api.get(base + "/messages").set("x-user-id", String(a.id));
  assert.equal((await get().expect(200)).body.messages.length, 1);
  await get().query({ cursor: "broken" }).expect(400);
  await post("/chat/2147483647/message/send")
    .send({ senderId: a.id, text: " " })
    .expect(400);
  await post(base + "/message/send")
    .set("Content-Type", "application/json")
    .send("{")
    .expect(400);
});
test("group management, independent receipts and author-only changes", async () => {
  assert.ok(demo);
  const api = request(app);
  const user = () =>
    db.user.create({ data: { uid: randomUUID(), name: "Group test" } });
  const [a, b, c] = await Promise.all([user(), user(), user()]);
  const headers = (u: typeof a) => ({ "x-user-id": String(u.id) });
  const created = await api
    .post("/chat/group")
    .set(headers(a))
    .send({ name: "Team", memberIds: [b.id, b.id] })
    .expect(201);
  const chatId = created.body.chatId;
  const base = "/chat/" + chatId;
  const members = base + "/members";
  const add = (u: typeof a) =>
    api.post(members).set(headers(u)).send({ userId: c.id });
  await add(b).expect(403);
  await add(a).expect(204);
  await add(a).expect(204);
  await api
    .patch(base + "/group")
    .set(headers(a))
    .send({ name: "New team" })
    .expect(204);
  const list = await api
    .get("/user/" + c.id + "/chats")
    .set(headers(c))
    .expect(200);
  assert.equal(list.body.chats[0].name, "New team");
  assert.equal(list.body.chats[0].memberIds.length, 3);
  const key = randomUUID();
  const send = () =>
    api
      .post(base + "/message/send")
      .set(headers(b))
      .send({ senderId: b.id, text: "original", clientMessageId: key });
  const mid = (await send().expect(201)).body.messageId;
  const path = base + "/message/" + mid;
  const get = () =>
    api
      .get(base + "/messages")
      .set(headers(a))
      .expect(200);
  await Promise.all(
    [a, c].map((u) =>
      api
        .post(path + "/read")
        .set(headers(u))
        .send({ userId: u.id })
        .expect(204),
    ),
  );
  const receipts = (await get()).body.messages[0].receipts;
  assert.ok(receipts[a.id] && receipts[c.id]);
  await api.patch(path).set(headers(a)).send({ text: "forbidden" }).expect(403);
  await api.delete(path).set(headers(a)).expect(403);
  await api.patch(path).set(headers(b)).send({ text: "edited" }).expect(204);
  await send().expect(200);
  assert.equal((await get()).body.messages[0].text, "edited");
  await api.delete(path).set(headers(b)).expect(204);
  await api.delete(path).set(headers(b)).expect(204);
  await api.patch(path).set(headers(b)).send({ text: "restore" }).expect(410);
  await send().expect(410);
  const deleted = (await get()).body.messages[0];
  assert.equal(deleted.text, "");
  assert.ok(deleted.deletedAt);
  await api
    .delete(members + "/" + a.id)
    .set(headers(a))
    .expect(409);
  await api
    .delete(members + "/" + c.id)
    .set(headers(a))
    .expect(204);
  await api
    .get(base + "/messages")
    .set(headers(c))
    .expect(403);
  await api
    .delete(members + "/" + b.id)
    .set(headers(b))
    .expect(204);
  await send().expect(403);
  const direct = await api
    .post("/chat/create")
    .set(headers(a))
    .send({ userAId: a.id, userBId: b.id })
    .expect(200);
  const directBase = "/chat/" + direct.body.chatId;
  await api
    .post(directBase + "/members")
    .set(headers(a))
    .send({ userId: c.id })
    .expect(403);
  const msg = await api
    .post(directBase + "/message/send")
    .set(headers(a))
    .send({ senderId: a.id, text: "hello" })
    .expect(201);
  const directPath = directBase + "/message/" + msg.body.messageId;
  await api.patch(directPath).set(headers(a)).send({ text: "new" }).expect(204);
  await api.delete(directPath).set(headers(a)).expect(204);
});
