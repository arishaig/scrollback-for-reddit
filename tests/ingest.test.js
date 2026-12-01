const test = require("node:test");
const assert = require("node:assert/strict");
const { BRC, IDBFactory, msg, member, createRedditDb, memoryStorage } = require("./helpers");

const ROOM = "!room1:reddit.com";
const TOKEN = { "chat:access-token": JSON.stringify({ token: "tok", expires: Date.now() + 3600e3 }) };

// Fake /events server holding seq 1..n; honours seq/before like the real API.
function fakeServer(n, { failFirst } = {}) {
  const calls = [];
  const server = { calls, get n() { return n; }, set n(v) { n = v; } };
  let failed = false;
  const fetchFn = async (url, init) => {
    const u = new URL(url);
    calls.push({ path: u.pathname, params: Object.fromEntries(u.searchParams), auth: init.headers.Authorization });
    if (failFirst && !failed) {
      failed = true;
      return { status: failFirst, ok: false, json: async () => ({ errcode: "M_LIMIT_EXCEEDED", retry_after_ms: 1 }) };
    }
    const before = Number(u.searchParams.get("before"));
    const seq = u.searchParams.has("seq") ? Number(u.searchParams.get("seq")) : n;
    const lo = Math.max(1, seq - (u.searchParams.has("seq") ? before : before - 1));
    const events = [];
    for (let s = lo; s <= seq; s++) events.push(msg(s));
    return { status: 200, ok: true, json: async () => ({ events, state: [member("@t2_alice:reddit.com", "Alice")] }) };
  };
  return Object.assign(server, { fetchFn });
}

test("ingests Reddit's cache, including names and redactions", async () => {
  const idb = new IDBFactory();
  await createRedditDb(idb, [msg(1, { body: "keep" }), msg(2, { body: "gone", extra: { unsigned: { redacted_because: {} } } })],
    [[ROOM, member("@t2_alice:reddit.com", "Alice")], [ROOM, { type: "m.room.name", state_key: "", content: { name: "Pizza club" } }]], [ROOM]);
  const store = new BRC.IndexStore(new IDBFactory());
  const r = await BRC.ingestRedditCache(store, { idb });
  assert.deepEqual(r, { rooms: 1, messages: 1 });
  assert.deepEqual((await store.getMessages()).map((m) => m.body), ["keep"]);
  assert.equal((await store.getUsers()).get("@t2_alice:reddit.com").name, "Alice");
  assert.equal((await store.getRoom(ROOM)).name, "Pizza club");
});

test("backfill pages back to the start, anchored on the oldest seq", async () => {
  const store = new BRC.IndexStore(new IDBFactory());
  const { fetchFn, calls } = fakeServer(250);
  const r = await BRC.backfillRoom(store, ROOM, { fetchFn, storage: memoryStorage(TOKEN), delayMs: 0 });
  assert.equal(r.reachedStart, true);
  assert.equal(await store.countMessages(ROOM), 250);
  assert.equal(calls[0].path, `/_matrix/client/v3/rooms/${encodeURIComponent(ROOM)}/events`);
  assert.deepEqual(calls[0].params, { dir: "b", before: "100", include: "timeline,state" });
  assert.deepEqual(calls[1].params, { seq: "151", before: "99", include: "timeline,state" });
  assert.equal(calls[0].auth, "Bearer tok");
  const tl = await store.getMainTimeline(ROOM);
  assert.deepEqual([tl[0].mainSeq, tl.at(-1).mainSeq], [1, 250]);
  assert.equal((await store.getRoom(ROOM)).reachedStart, true);
});

const opts = (fetchFn, extra = {}) => ({ fetchFn, storage: memoryStorage(TOKEN), delayMs: 0, ...extra });

test("fills gaps between disjoint cached windows", async () => {
  const store = new BRC.IndexStore(new IDBFactory());
  const cached = [];
  for (let s = 500; s < 600; s++) cached.push(msg(s));
  for (let s = 2000; s < 2100; s++) cached.push(msg(s));
  await BRC.ingestEvents(store, ROOM, cached);
  const { fetchFn } = fakeServer(2500);
  const r = await BRC.backfillRoom(store, ROOM, opts(fetchFn));
  assert.equal(r.reachedStart, true);
  assert.equal(await store.countMessages(ROOM), 2500);
});

test("re-run after new messages fetches only the gap", async () => {
  const store = new BRC.IndexStore(new IDBFactory());
  const server = fakeServer(250);
  await BRC.backfillRoom(store, ROOM, opts(server.fetchFn));
  server.n = 600;
  server.calls.length = 0;
  const r = await BRC.backfillRoom(store, ROOM, opts(server.fetchFn));
  assert.equal(r.reachedStart, true);
  assert.equal(await store.countMessages(ROOM), 600);
  assert.ok(server.calls.length <= 5, `expected few requests, got ${server.calls.length}`);
  const room = await store.getRoom(ROOM);
  assert.deepEqual(room.covered, [[1, 600]]);
});

test("not complete while a gap remains; cancel then resume finishes", async () => {
  const store = new BRC.IndexStore(new IDBFactory());
  const server = fakeServer(250);
  await BRC.backfillRoom(store, ROOM, opts(server.fetchFn));
  server.n = 1000;
  const ctrl = new AbortController();
  await assert.rejects(BRC.backfillRoom(store, ROOM, opts(server.fetchFn, { signal: ctrl.signal, delayMs: 20, onProgress: () => ctrl.abort() })), { code: "aborted" });
  assert.equal((await store.getRoom(ROOM)).reachedStart, false);
  const r = await BRC.backfillRoom(store, ROOM, opts(server.fetchFn));
  assert.equal(r.reachedStart, true);
  assert.equal(await store.countMessages(ROOM), 1000);
});

test("empty room is complete after one request", async () => {
  const store = new BRC.IndexStore(new IDBFactory());
  const fetchFn = async () => ({ status: 200, ok: true, json: async () => ({ events: [], state: [] }) });
  const r = await BRC.backfillRoom(store, ROOM, opts(fetchFn));
  assert.deepEqual(r, { pages: 1, fetched: 0, grew: false, reachedStart: true });
});

test("token: current {token, expires} format, legacy fallback, expiry", () => {
  assert.equal(BRC.readToken(memoryStorage(TOKEN)), "tok");
  assert.equal(BRC.readToken(memoryStorage({ "chat:access-token": JSON.stringify({ token: "old", expires: 1 }) })), null);
  assert.equal(BRC.readToken(memoryStorage({ "chat:matrix-access-token": JSON.stringify("legacy") })), "legacy");
});

test("interval merging", () => {
  assert.deepEqual(BRC.addInterval([[1, 5], [10, 20]], 6, 9), [[1, 20]]);
  assert.deepEqual(BRC.addInterval([[10, 20]], 1, 3), [[1, 3], [10, 20]]);
});

test("backfill waits out rate limits", async () => {
  const store = new BRC.IndexStore(new IDBFactory());
  const { fetchFn, calls } = fakeServer(50, { failFirst: 429 });
  const r = await BRC.backfillRoom(store, ROOM, { fetchFn, storage: memoryStorage(TOKEN), delayMs: 0 });
  assert.equal(r.reachedStart, true);
  assert.ok(calls.length >= 2);
});

test("backfill stops on auth errors and when signed out", async () => {
  const store = new BRC.IndexStore(new IDBFactory());
  const { fetchFn } = fakeServer(50, { failFirst: 401 });
  await assert.rejects(BRC.backfillRoom(store, ROOM, { fetchFn, storage: memoryStorage(TOKEN), delayMs: 0 }), { code: "auth" });
  await assert.rejects(BRC.backfillRoom(store, ROOM, { fetchFn, storage: memoryStorage(), delayMs: 0 }), { code: "no-token" });
});

test("backfill can be cancelled", async () => {
  const store = new BRC.IndexStore(new IDBFactory());
  const ctrl = new AbortController();
  const { fetchFn } = fakeServer(1000);
  const p = BRC.backfillRoom(store, ROOM, { fetchFn, storage: memoryStorage(TOKEN), delayMs: 50, signal: ctrl.signal, onProgress: () => ctrl.abort() });
  await assert.rejects(p, { code: "aborted" });
  assert.equal(await store.countMessages(ROOM), 100);
});

// Server with one thread (root = main seq 7) holding `replies` replies; honours parent/seq/before.
function threadServer(replies) {
  const calls = [];
  const fetchFn = async (url) => {
    const u = new URL(url);
    calls.push(Object.fromEntries(u.searchParams));
    const parent = u.searchParams.get("parent");
    const events = [];
    if (parent === "7") {
      const before = Number(u.searchParams.get("before"));
      const hi = u.searchParams.has("seq") ? Number(u.searchParams.get("seq")) : replies;
      const lo = Math.max(1, hi - (u.searchParams.has("seq") ? before : before - 1));
      for (let n = lo; n <= hi; n++) {
        events.push(msg(1000 + n, { extra: { seq_id: `7.${n}`, content: { msgtype: "m.text", body: `reply ${n}`, "m.relates_to": { rel_type: "m.thread", event_id: "$root" } } } }));
      }
    }
    return { status: 200, ok: true, json: async () => ({ events, state: [] }) };
  };
  return { calls, fetchFn };
}

test("thread backfill pages each thread by parent and only re-fetches threads that grew", async () => {
  const store = new BRC.IndexStore(new IDBFactory());
  const root = msg(7, { extra: { event_id: "$root", unsigned: { "m.relations": { "m.thread": { count: 230, latest_event: {} } } } } });
  await BRC.ingestEvents(store, ROOM, [msg(6), root]);
  const server = threadServer(230);
  const r = await BRC.backfillThreads(store, ROOM, opts(server.fetchFn));
  assert.equal(r.threads, 1);
  assert.deepEqual(server.calls[0], { parent: "7", dir: "b", before: "100", include: "timeline,state" });
  assert.deepEqual(server.calls[1], { parent: "7", seq: "131", before: "99", include: "timeline,state" });
  assert.equal(server.calls.length, 3);
  assert.equal((await store.getMessages(ROOM)).filter((m) => m.threadRoot === "$root").length, 230);
  assert.equal((await store.getRoom(ROOM)).threadSync.$root, 230);
  server.calls.length = 0;
  assert.equal((await BRC.backfillThreads(store, ROOM, opts(server.fetchFn))).threads, 0);
  assert.equal(server.calls.length, 0);
});
