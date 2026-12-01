// Loads the extension libraries into this process with an isolated fake IndexedDB.
require("fake-indexeddb/auto");
const { IDBFactory } = require("fake-indexeddb");
for (const f of ["text", "events", "db", "reddit-store", "matrix-api", "ingest", "search", "timeline", "analytics", "snoomoji", "export", "tz-coords", "sun", "live", "notify"]) require(`../src/lib/${f}.js`);

const BRC = globalThis.BRC;

// Synthetic main-timeline message event.
function msg(seq, { body = `message ${seq}`, sender = "@t2_alice:reddit.com", room = "!room1:reddit.com", ts, extra = {} } = {}) {
  return {
    type: "m.room.message",
    event_id: `$ev${seq}_${room.length}`,
    room_id: room,
    sender,
    origin_server_ts: ts ?? 1700000000000 + seq * 60000,
    seq_id: String(seq),
    content: { msgtype: "m.text", body },
    unsigned: {},
    ...extra,
  };
}

const member = (userId, displayname) => ({ type: "m.room.member", state_key: userId, content: { membership: "join", displayname } });

// Creates a database with Reddit's reddit-chat-store v1 schema (see docs/FINDINGS.md).
function createRedditDb(idb, rows = [], stateRows = [], roomIds = []) {
  return new Promise((resolve, reject) => {
    const r = idb.open("reddit-chat-store", 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore("sync");
      db.createObjectStore("account_data", { keyPath: ["room_id", "event_type"] }).createIndex("account_data@room_id", "room_id");
      const rooms = db.createObjectStore("rooms", { keyPath: "room_id" });
      rooms.createIndex("rooms@membership", "membership");
      db.createObjectStore("room_state", { keyPath: ["room_id", "event_type", "state_key"] }).createIndex("room_state@room_id", "room_id");
      const tl = db.createObjectStore("room_timeline", { keyPath: ["room_id", "scope", "parent_id", "seq_id"] });
      tl.createIndex("room_timeline@room_id|scope|parent_id|seq_id", ["room_id", "scope", "parent_id", "seq_id"], { unique: true });
      tl.createIndex("room_timeline@room_id", "room_id");
      tl.createIndex("room_timeline@sender_id", "sender_id");
    };
    r.onsuccess = () => {
      const db = r.result;
      const tx = db.transaction(["room_timeline", "room_state", "rooms"], "readwrite");
      for (const ev of rows) {
        tx.objectStore("room_timeline").put({ room_id: ev.room_id, scope: "", parent_id: "", seq_id: Number(ev.seq_id), sender_id: ev.sender, content: ev });
      }
      for (const [roomId, ev] of stateRows) {
        tx.objectStore("room_state").put({ room_id: roomId, event_type: ev.type, state_key: ev.state_key || "", content: ev });
      }
      for (const id of roomIds) tx.objectStore("rooms").put({ room_id: id, membership: "join" });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    r.onerror = () => reject(r.error);
  });
}

// Writes (or redelivers) rows into an existing fake reddit-chat-store.
function putRedditRows(idb, rows) {
  return new Promise((resolve, reject) => {
    const r = idb.open("reddit-chat-store");
    r.onsuccess = () => {
      const db = r.result;
      const tx = db.transaction("room_timeline", "readwrite");
      for (const ev of rows) {
        const [parent, seq] = String(ev.seq_id).includes(".") ? String(ev.seq_id).split(".") : ["", ev.seq_id];
        tx.objectStore("room_timeline").put({ room_id: ev.room_id, scope: "", parent_id: parent, seq_id: Number(seq), sender_id: ev.sender, content: ev });
      }
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    r.onerror = () => reject(r.error);
  });
}

function memoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

module.exports = { BRC, IDBFactory, msg, member, createRedditDb, putRedditRows, memoryStorage };
