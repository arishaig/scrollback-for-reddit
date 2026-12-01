// The extension's own message index, stored in a separate IndexedDB database
// on the page origin. Never touches Reddit's databases.
(function (BRC) {
  "use strict";

  const DB_NAME = "better-reddit-chat";
  const DB_VERSION = 2;
  const MESSAGES = "messages";
  const RAW = "raw"; // full original event JSON by eventId, for rendering with Reddit's own components
  const USERS = "users";
  const ROOMS = "rooms";

  const req = (r) => new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const done = (tx) => new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("transaction aborted"));
  });

  class IndexStore {
    constructor(idb = globalThis.indexedDB, name = DB_NAME) {
      this.idb = idb;
      this.name = name;
      this.db = null;
    }

    async open() {
      if (this.db) return this.db;
      const r = this.idb.open(this.name, DB_VERSION);
      r.onupgradeneeded = (e) => {
        const db = r.result;
        if (e.oldVersion < 1) {
          const m = db.createObjectStore(MESSAGES, { keyPath: "eventId" });
          m.createIndex("roomId", "roomId");
          m.createIndex("mainTimeline", ["roomId", "mainSeq"]);
          db.createObjectStore(USERS, { keyPath: "userId" });
          db.createObjectStore(ROOMS, { keyPath: "roomId" });
        }
        if (e.oldVersion < 2) {
          db.createObjectStore(RAW, { keyPath: "event_id" });
          // v1 records have no raw events and their history coverage would skip refetching them:
          // start the index over (history downloads again automatically).
          for (const n of [MESSAGES, USERS, ROOMS]) if (e.oldVersion >= 1) r.transaction.objectStore(n).clear();
        }
      };
      this.db = await req(r);
      this.db.onversionchange = () => { this.db.close(); this.db = null; };
      return this.db;
    }

    close() {
      if (this.db) this.db.close();
      this.db = null;
    }

    // Upserts message records (+ their raw events) and removes redacted ids. Returns counts.
    async putMessages(records, removeIds = [], raws = []) {
      const db = await this.open();
      const tx = db.transaction([MESSAGES, RAW], "readwrite");
      const s = tx.objectStore(MESSAGES), raw = tx.objectStore(RAW);
      for (const rec of records) s.put(rec);
      for (const ev of raws) if (ev && ev.event_id) raw.put(ev);
      for (const id of removeIds) { s.delete(id); raw.delete(id); }
      await done(tx);
      return { put: records.length, removed: removeIds.length };
    }

    // Raw events by id (missing ids are absent from the map).
    async getRaw(ids) {
      const db = await this.open();
      const s = db.transaction(RAW).objectStore(RAW);
      const out = new Map();
      await Promise.all(ids.map((id) => req(s.get(id)).then((v) => { if (v) out.set(id, v); })));
      return out;
    }

    async putUsers(users) {
      if (!users.length) return;
      const db = await this.open();
      const tx = db.transaction(USERS, "readwrite");
      const s = tx.objectStore(USERS);
      for (const u of users) s.put(u);
      await done(tx);
    }

    async getUsers() {
      const db = await this.open();
      const all = await req(db.transaction(USERS).objectStore(USERS).getAll());
      return new Map(all.map((u) => [u.userId, u]));
    }

    async getRoom(roomId) {
      const db = await this.open();
      return (await req(db.transaction(ROOMS).objectStore(ROOMS).get(roomId))) || { roomId };
    }

    async getRooms() {
      const db = await this.open();
      const all = await req(db.transaction(ROOMS).objectStore(ROOMS).getAll());
      return new Map(all.map((r) => [r.roomId, r]));
    }

    async updateRoom(roomId, patch) {
      const db = await this.open();
      const tx = db.transaction(ROOMS, "readwrite");
      const s = tx.objectStore(ROOMS);
      const cur = (await req(s.get(roomId))) || { roomId };
      const next = { ...cur, ...patch, roomId };
      s.put(next);
      await done(tx);
      return next;
    }

    // All messages, or one room's messages (unordered).
    async getMessages(roomId) {
      const db = await this.open();
      const s = db.transaction(MESSAGES).objectStore(MESSAGES);
      return req(roomId ? s.index("roomId").getAll(roomId) : s.getAll());
    }

    // Main-timeline messages of a room, oldest first.
    async getMainTimeline(roomId) {
      const db = await this.open();
      const idx = db.transaction(MESSAGES).objectStore(MESSAGES).index("mainTimeline");
      return req(idx.getAll(IDBKeyRange.bound([roomId, -Infinity], [roomId, Infinity])));
    }

    async countMessages(roomId) {
      const db = await this.open();
      const s = db.transaction(MESSAGES).objectStore(MESSAGES);
      return req(roomId ? s.index("roomId").count(roomId) : s.count());
    }

    async clear() {
      const db = await this.open();
      const tx = db.transaction([MESSAGES, USERS, ROOMS, RAW], "readwrite");
      for (const n of [MESSAGES, USERS, ROOMS, RAW]) tx.objectStore(n).clear();
      await done(tx);
    }
  }

  Object.assign(BRC, { IndexStore, INDEX_DB_NAME: DB_NAME });
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
