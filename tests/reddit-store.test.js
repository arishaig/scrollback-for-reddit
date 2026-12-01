const test = require("node:test");
const assert = require("node:assert/strict");
const { BRC, IDBFactory, msg, member, createRedditDb } = require("./helpers");

test("never creates Reddit's database when it is missing", async () => {
  const idb = new IDBFactory();
  assert.equal(await BRC.redditStore.openExisting(idb), null);
  assert.deepEqual((await idb.databases()).map((d) => d.name), []);
});

test("does not create it even without indexedDB.databases()", async () => {
  const idb = new IDBFactory();
  const noEnum = { open: (...a) => idb.open(...a) };
  assert.equal(await BRC.redditStore.openExisting(noEnum), null);
  assert.deepEqual((await idb.databases()).map((d) => d.name), []);
});

test("reads rooms, timeline and state read-only", async () => {
  const idb = new IDBFactory();
  const room = "!room1:reddit.com";
  await createRedditDb(idb, [msg(1), msg(2)], [[room, member("@t2_alice:reddit.com", "Alice")]], [room]);
  assert.deepEqual(await BRC.redditStore.listRoomIds(idb), [room]);
  const data = await BRC.redditStore.readRoom(room, idb);
  assert.deepEqual(data.events.map((e) => e.seq_id), ["1", "2"]);
  assert.equal(data.state[0].content.displayname, "Alice");
});

test("closes its connection so Reddit's own upgrades are never blocked", async () => {
  const idb = new IDBFactory();
  await createRedditDb(idb, [msg(1)], [], ["!room1:reddit.com"]);
  await BRC.redditStore.readRoom("!room1:reddit.com", idb);
  const upgraded = await new Promise((resolve, reject) => {
    const r = idb.open("reddit-chat-store", 2);
    r.onblocked = () => reject(new Error("blocked"));
    r.onsuccess = () => { r.result.close(); resolve(true); };
    r.onerror = () => reject(r.error);
  });
  assert.ok(upgraded);
});

test("tolerates an unexpected schema", async () => {
  const idb = new IDBFactory();
  await new Promise((resolve) => {
    const r = idb.open("reddit-chat-store", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("something_else");
    r.onsuccess = () => { r.result.close(); resolve(); };
  });
  assert.deepEqual(await BRC.redditStore.listRoomIds(idb), []);
  assert.deepEqual(await BRC.redditStore.readRoom("!x", idb), { events: [], state: [] });
});
