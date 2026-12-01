const test = require("node:test");
const assert = require("node:assert/strict");
const { BRC, msg, member } = require("./helpers");

test("seq_id parsing", () => {
  assert.deepEqual(BRC.parseSeqId("123"), { mainSeq: 123, scoped: false });
  assert.equal(BRC.parseSeqId("r12").mainSeq, undefined);
  assert.equal(BRC.parseSeqId("45.6").mainSeq, undefined);
  assert.equal(BRC.parseSeqId(undefined).mainSeq, undefined);
});

test("main timeline message", () => {
  const r = BRC.normalizeEvent(msg(7, { body: "hello" }));
  assert.equal(r.mainSeq, 7);
  assert.equal(r.body, "hello");
  assert.equal(r.threadRoot, undefined);
});

test("thread reply is linked to its root and kept off the main timeline", () => {
  const ev = msg(3, { extra: { seq_id: "10.3", content: { msgtype: "m.text", body: "reply", "m.relates_to": { rel_type: "m.thread", event_id: "$root" } } } });
  const r = BRC.normalizeEvent(ev);
  assert.equal(r.threadRoot, "$root");
  assert.equal(r.mainSeq, undefined);
});

test("non-messages and redacted messages are skipped", () => {
  assert.equal(BRC.normalizeEvent({ type: "m.reaction", event_id: "$x", content: {} }), null);
  assert.equal(BRC.normalizeEvent(msg(1, { extra: { content: {} } })), null);
  assert.equal(BRC.normalizeEvent(msg(1, { extra: { unsigned: { redacted_because: {} } } })), null);
});

test("redactions remove targets", () => {
  const ids = BRC.redactedIds([
    { type: "m.room.redaction", redacts: "$a", content: {} },
    { type: "m.room.redaction", content: { redacts: "$b" } },
    msg(1, { extra: { event_id: "$c", content: {} } }),
    msg(2),
  ]);
  assert.deepEqual(ids, ["$a", "$b", "$c"]);
});

test("member names prefer displayname, fall back to reddit profile username", () => {
  const names = BRC.memberNames([
    member("@t2_a:reddit.com", "Alice"),
    { type: "m.room.member", state_key: "@t2_b:reddit.com", content: {}, unsigned: { "m.relations": { "com.reddit.profile": { username: "bob" } } } },
  ]);
  assert.deepEqual(names.map((n) => n.name), ["Alice", "bob"]);
});
