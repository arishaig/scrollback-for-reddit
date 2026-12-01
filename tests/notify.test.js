const test = require("node:test");
const assert = require("node:assert");
require("./helpers");
const BRC = globalThis.BRC;

const rec = (id, o = {}) => ({ eventId: id, sender: "@t2_bob:reddit.com", ts: 1000000, body: "hi", msgtype: "m.text", ...o });
const ctx = (o = {}) => ({ selfId: "@t2_me:reddit.com", isBlocked: () => false, seen: new Set(), now: 1000500, ...o });

test("announces fresh messages from others, oldest first, once", () => {
  const c = ctx();
  const out = BRC.pickNotifiable([rec("b", { ts: 1000200 }), rec("a", { ts: 1000100 })], c);
  assert.deepStrictEqual(out.map((r) => r.eventId), ["a", "b"]);
  assert.strictEqual(BRC.pickNotifiable([rec("a")], c).length, 0);
});

test("skips own, blocked, old, and system messages", () => {
  const out = BRC.pickNotifiable([
    rec("own", { sender: "@t2_me:reddit.com" }), rec("blk", { sender: "@t2_x:reddit.com" }), rec("old", { ts: 1 }),
    rec("sys", { kind: "system" }),
  ], ctx({ isBlocked: (u) => u === "@t2_x:reddit.com" }));
  assert.strictEqual(out.length, 0);
});

test("describe hides text unless preview is on, and truncates", () => {
  assert.deepStrictEqual(BRC.describeNotification(rec("a"), { preview: false, sender: "Bob", room: "Team" }), { title: "Bob · Team", body: "New message" });
  assert.strictEqual(BRC.describeNotification(rec("a", { body: "x".repeat(300) }), { preview: true, sender: "Bob", room: "Bob" }).body.length, 138);
  assert.strictEqual(BRC.describeNotification(rec("a"), { preview: true, sender: "Bob", room: "Bob" }).title, "Bob");
});

test("thread replies are announced and marked as such", () => {
  const out = BRC.pickNotifiable([rec("t", { threadRoot: "$r" })], ctx());
  assert.strictEqual(out.length, 1);
  assert.strictEqual(BRC.describeNotification(out[0], { preview: true, sender: "Bob", room: "Team" }).title, "Bob · Team (thread)");
});
