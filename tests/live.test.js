const test = require("node:test");
const assert = require("node:assert/strict");
const { BRC, IDBFactory, msg, createRedditDb, putRedditRows, memoryStorage } = require("./helpers");

const ROOM = "!room1:reddit.com";

test("normalizeEvent keeps media, reactions, thread summary; indexes stickers", () => {
  const gif = msg(16, { extra: { content: { msgtype: "m.image", body: "Image", url: "mxc://reddit.com/abc",
    info: { w: 480, h: 270, mimetype: "image/gif" }, "com.reddit.nsfw_image": false, "com.reddit.blurred_url": "mxc://reddit.com/blur_abc" } } });
  assert.deepEqual(BRC.normalizeEvent(gif).media, { mxc: "mxc://reddit.com/abc", mimetype: "image/gif", w: 480, h: 270, blurMxc: "mxc://reddit.com/blur_abc" });
  const reacted = msg(15, { extra: { unsigned: { "m.relations": {
    "m.annotation": [{ key: "7url39xga7081.gif", count: 2, current_user_annotation_event_id: "$mine" }, { key: "x.gif", count: 0 }],
    "m.thread": { count: 3, latest_event: { origin_server_ts: 123 } } } } } });
  const r = BRC.normalizeEvent(reacted);
  assert.deepEqual(r.reactions, [{ key: "7url39xga7081.gif", count: 2, mine: "$mine" }]);
  assert.deepEqual(r.thread, { count: 3, latestTs: 123 });
  const sticker = { type: "m.sticker", event_id: "$s", room_id: ROOM, sender: "@a", origin_server_ts: 1, seq_id: "20", content: { body: "wave", url: "mxc://reddit.com/s1", info: {} } };
  const s = BRC.normalizeEvent(sticker);
  assert.equal(s.msgtype, "m.sticker");
  assert.equal(s.media.sticker, true);
  assert.equal(s.mainSeq, 20);
});

test("tailRoom returns newest main-timeline events only", async () => {
  const idb = new IDBFactory();
  await createRedditDb(idb, [msg(1), msg(2), msg(3)], [], [ROOM]);
  await putRedditRows(idb, [msg(0, { extra: { seq_id: "2.0", event_id: "$thread" } })]);
  const tail = await BRC.redditStore.tailRoom(ROOM, 2, idb);
  assert.deepEqual(tail.map((e) => e.seq_id), ["3", "2"]);
  // Limits at and past the row count, 1, and other rooms' rows on either side of the range.
  await putRedditRows(idb, [msg(5, { room: "!a:reddit.com" }), msg(9, { room: "!z:reddit.com" })]);
  const seqs = async (n) => (await BRC.redditStore.tailRoom(ROOM, n, idb)).map((e) => e.seq_id);
  assert.deepEqual(await seqs(3), ["3", "2", "1"]);
  assert.deepEqual(await seqs(10), ["3", "2", "1"]);
  assert.deepEqual(await seqs(1), ["3"]);
  assert.deepEqual(await BRC.redditStore.tailRoom("!empty:reddit.com", 5, idb), []);
});

test("LiveRoom reports new rows, in-place redeliveries and deletions once", async () => {
  const idb = new IDBFactory();
  await createRedditDb(idb, [msg(1), msg(2)], [], [ROOM]);
  const store = new BRC.IndexStore(new IDBFactory());
  const seen = [];
  const live = new BRC.LiveRoom(store, ROOM, (c) => seen.push(c), { idb });
  await live.check(true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].changed.length, 2);

  assert.deepEqual(await live.check(), { changed: [], removed: [], read: 2, fresh: 0 }, "no changes, no callback");
  assert.equal(seen.length, 1);

  await putRedditRows(idb, [msg(3, { body: "new one" })]);
  await live.check();
  assert.deepEqual(seen[1].changed.map((r) => r.body), ["new one"]);

  // Reaction arrives as a redelivery of message 2.
  await putRedditRows(idb, [msg(2, { extra: { unsigned: { "m.relations": { "m.annotation": [{ key: "k.gif", count: 1 }] }, "com.reddit.redelivered": true } } })]);
  await live.check();
  assert.deepEqual(seen[2].changed[0].reactions, [{ key: "k.gif", count: 1 }]);
  assert.equal((await store.getMessages(ROOM)).find((m) => m.mainSeq === 2).reactions[0].count, 1);

  // Deletion arrives as a redelivery with redacted_because.
  await putRedditRows(idb, [msg(3, { extra: { content: {}, unsigned: { redacted_because: {} } } })]);
  await live.check();
  assert.deepEqual(seen[3].removed, [msg(3).event_id]);
  assert.equal(await store.countMessages(ROOM), 2);
});

test("LiveRoom seeded with the room-open read only reports what changed since", async () => {
  const idb = new IDBFactory();
  await createRedditDb(idb, [msg(1), msg(2)], [], [ROOM]);
  const store = new BRC.IndexStore(new IDBFactory());
  const seen = [];
  const live = new BRC.LiveRoom(store, ROOM, (c) => seen.push(c), { idb, seed: [msg(1), msg(2, { body: "old text" })] });
  await live.check(true);
  assert.deepEqual(seen.map((c) => c.changed.map((r) => r.mainSeq)), [[2]], "message 1 is unchanged, message 2 differs from the seed");
});

test("LiveRoom: full re-reads are time-based, not every N ticks", async () => {
  const idb = new IDBFactory();
  await createRedditDb(idb, [msg(1)], [], [ROOM]);
  const fulls = [];
  const live = new BRC.LiveRoom(new BRC.IndexStore(new IDBFactory()), ROOM, () => {}, { idb, fullMs: 60000 });
  live.check = async (full) => { fulls.push(full); return {}; };
  live.running = true;
  for (let i = 0; i < 25; i++) await live.poll();
  live.stop();
  assert.deepEqual(fulls.filter(Boolean).length, 1);
});

test("api.react / api.redact send Reddit's payloads with the session token", async () => {
  const calls = [];
  const fetchFn = async (url, init) => { calls.push({ url, method: init.method, body: init.body && JSON.parse(init.body), auth: init.headers.Authorization }); return { status: 200, ok: true, json: async () => ({ event_id: "$new" }) }; };
  const storage = memoryStorage({ "chat:access-token": JSON.stringify({ token: "tok", expires: Date.now() + 1e6 }) });
  await BRC.api.react(ROOM, "$target", "7url39xga7081.gif", { fetchFn, storage });
  await BRC.api.redact(ROOM, "$target", { fetchFn, storage });
  assert.match(calls[0].url, /\/_matrix\/client\/v3\/rooms\/!room1%3Areddit\.com\/send\/m\.reaction\/brc/);
  assert.equal(calls[0].method, "PUT");
  assert.deepEqual(calls[0].body, { "m.relates_to": { event_id: "$target", key: "7url39xga7081.gif", rel_type: "m.annotation" } });
  assert.match(calls[1].url, /\/redact\/%24target\/brc/);
  assert.deepEqual(calls[1].body, {});
  assert.equal(calls[1].auth, "Bearer tok");
});

test("api errors: 4xx is not retried and carries the server message", async () => {
  let n = 0;
  const fetchFn = async () => { n++; return { status: 400, ok: false, json: async () => ({ errcode: "M_INVALID_ARGUMENT_VALUE", error: "reaction key is not supported" }) }; };
  const storage = memoryStorage({ "chat:access-token": JSON.stringify({ token: "tok", expires: Date.now() + 1e6 }) });
  await assert.rejects(BRC.api.react(ROOM, "$t", "bad", { fetchFn, storage }), { code: "client", message: "reaction key is not supported" });
  assert.equal(n, 1);
});

test("snoomoji data", () => {
  assert.equal(BRC.snoomoji.QUICK.length, 5);
  assert.equal(BRC.snoomoji.get("7url39xga7081.gif").name, "thumbs_up");
  assert.equal(BRC.snoomoji.url("a.gif"), "https://i.redd.it/a.gif");
});

test("moderation: potentially_toxic collapse flag and hide_user_content users", () => {
  const toxic = msg(5, { extra: { unsigned: { "m.relations": { "com.reddit.potentially_toxic": { collapse: true } } } } });
  assert.equal(BRC.normalizeEvent(toxic).collapsed, true);
  assert.equal(BRC.normalizeEvent(msg(6)).collapsed, undefined);
  const ids = BRC.hiddenUserIds([
    { type: "com.reddit.hide_user_content", content: { remove: true, target_user_id: "@t2_a:reddit.com" } },
    { type: "com.reddit.hide_user_content", content: { remove: false, target_user_id: "@t2_b:reddit.com" } },
    { type: "m.room.member", state_key: "@t2_c:reddit.com", content: {}, unsigned: { "m.relations": { "com.reddit.hide_user_content": { remove: true } } } },
  ]);
  assert.deepEqual([...ids].sort(), ["@t2_a:reddit.com", "@t2_c:reddit.com"]);
});

test("raw events are stored alongside records and removed with redactions", async () => {
  const store = new BRC.IndexStore(new IDBFactory());
  await BRC.ingestEvents(store, ROOM, [msg(1), msg(2)]);
  let raw = await store.getRaw([msg(1).event_id, msg(2).event_id, "$nope"]);
  assert.equal(raw.size, 2);
  assert.equal(raw.get(msg(1).event_id).content.body, "message 1");
  await BRC.ingestEvents(store, ROOM, [{ type: "m.room.redaction", redacts: msg(1).event_id, content: {} }]);
  raw = await store.getRaw([msg(1).event_id]);
  assert.equal(raw.size, 0);
});

test("member avatars from Reddit's profile relation", () => {
  const [u] = BRC.memberNames([{ type: "m.room.member", state_key: "@t2_a:reddit.com", content: { displayname: "A" },
    unsigned: { "m.relations": { "com.reddit.profile": { username: "a", snoovatar_url: "https://i.redd.it/snoo.png", icon_url: "https://x/icon.png" } } } }]);
  assert.equal(u.avatar, "https://i.redd.it/snoo.png");
  const [v] = BRC.memberNames([{ type: "m.room.member", state_key: "@t2_b:reddit.com", content: { displayname: "B" },
    unsigned: { "m.relations": { "com.reddit.profile": { username: "b", snoovatar_url: "", icon_url: "javascript:alert(1)" } } } }]);
  assert.equal(v.avatar, undefined);
});

test("system events: normalized, shown per Reddit's rules, never searchable", async () => {
  const join = { type: "m.room.member", event_id: "$j", room_id: ROOM, sender: "@t2_a:reddit.com", state_key: "@t2_a:reddit.com", origin_server_ts: 5, seq_id: "9",
    content: { membership: "join", displayname: "A" }, unsigned: { prev_content: { membership: "invite" } } };
  const kick = { ...join, event_id: "$k", sender: "@t2_mod:reddit.com", seq_id: "10", content: { membership: "leave" }, unsigned: { prev_content: { membership: "join" } } };
  const rename = { type: "m.room.name", event_id: "$n", room_id: ROOM, sender: "@t2_a:reddit.com", state_key: "", origin_server_ts: 6, seq_id: "11", content: { name: "Club" } };
  const j = BRC.normalizeSystemEvent(join), k = BRC.normalizeSystemEvent(kick), n = BRC.normalizeSystemEvent(rename);
  assert.equal(j.kind, "system");
  assert.equal(BRC.systemVisible(j, "group"), true);
  assert.equal(BRC.systemVisible(j, "direct"), false);
  assert.equal(BRC.systemVisible(k, "group"), false, "kicks are hidden like Reddit does");
  assert.equal(BRC.systemVisible(n, "group"), true);
  assert.equal(BRC.chatTypeOf([{ type: "com.reddit.chat.type", content: { type: "direct" } }]), "direct");

  const store = new BRC.IndexStore(new IDBFactory());
  await BRC.ingestEvents(store, ROOM, [msg(8), join, rename, { type: "com.reddit.chat.type", event_id: "$t", room_id: ROOM, content: { type: "group" } }]);
  assert.equal((await store.getRoom(ROOM)).chatType, "group");
  assert.deepEqual((await store.getMainTimeline(ROOM)).map((r) => r.kind || "msg"), ["msg", "system", "system"]);
  const idx = new BRC.SearchIndex();
  await idx.load(store);
  assert.equal(idx.docs.length, 1);
});
