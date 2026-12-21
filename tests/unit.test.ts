import test from "node:test";
import assert from "node:assert/strict";
import { Timestamp } from "firebase-admin/firestore";
import { decode, encode, newer } from "../src/modules/message/order";
import { own, pathId } from "../src/core/http";
const a = { id: "a".repeat(20), createdAt: new Timestamp(123, 456) };
test("cursor preserves nanoseconds and ID", () =>
  assert.deepEqual(decode(encode(a)), a));
test("invalid cursor rejected", () => assert.throws(() => decode("bad")));
test("ties use document ID and duplicate updates do not advance", () => {
  assert.equal(newer(a, a), false);
  assert.ok(newer({ ...a, id: "b".repeat(20) }, a));
  assert.ok(!newer({ ...a, createdAt: new Timestamp(123, 455) }, a));
});
test("reject identity mismatch and invalid SQL IDs", () => {
  assert.throws(() => own(1, 2));
  for (const id of ["0", "-1", "1.5", "2147483648"])
    assert.equal(pathId.safeParse(id).success, false);
});
import {
  sendSchema,
  storedMessage,
  fromStore,
} from "../src/modules/message/schema";
import { listSchema } from "../src/modules/chat/schema";
test("message validation normalizes text and rejects invalid input", () => {
  assert.equal(sendSchema.parse({ senderId: 1, text: " test " }).text, "test");
  for (const text of [" ", "a".repeat(4001)])
    assert.equal(sendSchema.safeParse({ senderId: 1, text }).success, false);
  assert.equal(
    sendSchema.safeParse({ senderId: 1, text: "hi", clientMessageId: "bad" })
      .success,
    false,
  );
});
test("pagination limits and cursors are bounded", () => {
  for (const limit of ["0", "101", "1.2"])
    assert.equal(listSchema.safeParse({ limit }).success, false);
  assert.throws(() => decode(encode(a) + "!"));
  assert.deepEqual(listSchema.parse({ limit: "100", cursor: "2" }), {
    limit: 100,
    cursor: 2,
  });
});
test("storage decoder rejects corrupt records and strips unknown fields", () => {
  assert.throws(() => fromStore(storedMessage, { createdAt: "bad" }));
  assert.ok(
    !(
      "secret" in
      fromStore(storedMessage, {
        senderId: 1,
        text: "hi",
        createdAt: a.createdAt,
        secret: "x",
      })
    ),
  );
});
