const test = require("node:test");
const assert = require("node:assert/strict");
const { BRC, IDBFactory, msg, member } = require("./helpers");

async function setup() {
  const store = new BRC.IndexStore(new IDBFactory());
  await BRC.ingestEvents(store, "!a", [msg(1, { room: "!a", body: "pizza tonight" }), msg(2, { room: "!a", body: "no pizza", sender: "@t2_bob:reddit.com" })],
    [member("@t2_bob:reddit.com", "Bob")]);
  await BRC.ingestEvents(store, "!b", [msg(3, { room: "!b", body: "pizza elsewhere" })]);
  const idx = new BRC.SearchIndex();
  await idx.load(store);
  return idx;
}

test("scopes to the current chat unless All chats is chosen", async () => {
  const idx = await setup();
  assert.equal(idx.search("pizza", { currentRoomId: "!a" }).total, 2);
  assert.equal(idx.search("pizza", { currentRoomId: "!a", allRooms: true }).total, 3);
  assert.equal(idx.search("pizza in:here", { currentRoomId: "!a", allRooms: true }).total, 2);
});

test("newest first, sender display names searchable", async () => {
  const idx = await setup();
  const r = idx.search("pizza", { currentRoomId: "!a", allRooms: true });
  assert.deepEqual(r.results.map((d) => d.body), ["pizza elsewhere", "no pizza", "pizza tonight"]);
  assert.equal(idx.search("from:bob", { currentRoomId: "!a" }).results[0].body, "no pizza");
  assert.equal(idx.displayName("@t2_bob:reddit.com"), "Bob");
  assert.equal(idx.displayName("@t2_zed:reddit.com"), "t2_zed");
});

test("limit caps results but total counts all matches", async () => {
  const idx = await setup();
  const r = idx.search("pizza", { allRooms: true, limit: 1 });
  assert.equal(r.results.length, 1);
  assert.equal(r.total, 3);
});

test("search over 100k messages is fast", async () => {
  const idx = new BRC.SearchIndex();
  idx.docs = Array.from({ length: 100000 }, (_, i) => idx.toDoc({ eventId: `$${i}`, roomId: "!a", sender: "@u", ts: i, body: `message number ${i} about things`, msgtype: "m.text" }));
  const r = idx.search("99999 things", { currentRoomId: "!a" });
  assert.equal(r.total, 1);
  assert.ok(r.ms < 200, `took ${r.ms} ms`);
});
