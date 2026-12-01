// Read-only access to Reddit's own chat cache (IndexedDB "reddit-chat-store").
//
// Safety rules (the app wipes this DB if it hits errors, see FINDINGS.md):
//  - never create it: open without a version and abort any upgrade, which only
//    happens when the database does not exist yet;
//  - readonly transactions only;
//  - close on versionchange and after every read, so Reddit is never blocked.
(function (BRC) {
  "use strict";

  const NAME = "reddit-chat-store";
  const TIMELINE = "room_timeline";
  const STATE = "room_state";
  const TIMELINE_BY_ROOM = "room_timeline@room_id";
  const STATE_BY_ROOM = "room_state@room_id";
  const ROOMS = "rooms";

  // Only true when the browser positively confirms the database exists.
  async function exists(idb, name) {
    if (typeof idb.databases !== "function") return false;
    try {
      return (await idb.databases()).some((d) => d.name === name && d.version >= 1);
    } catch {
      return false;
    }
  }

  // Resolves to an open IDBDatabase, or null if it doesn't exist / can't be read.
  // (Aborting an upgrade can still leave an empty version-0 database behind, so
  // existence is checked first; the abort below only covers a deletion race.)
  async function openExisting(idb = globalThis.indexedDB, name = NAME) {
    if (!(await exists(idb, name))) return null;
    return new Promise((resolve) => {
      let r;
      try {
        r = idb.open(name);
      } catch {
        resolve(null);
        return;
      }
      r.onupgradeneeded = () => {
        // The database did not exist; abort so we don't create an empty one.
        try { r.transaction.abort(); } catch { /* already aborting */ }
      };
      r.onsuccess = () => {
        const db = r.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      r.onerror = (e) => {
        if (e && e.preventDefault) e.preventDefault();
        resolve(null);
      };
      r.onblocked = () => resolve(null);
    });
  }

  const req = (r) => new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

  function hasStores(db, names) {
    return names.every((n) => db.objectStoreNames.contains(n));
  }

  async function withDb(fn, idb, name) {
    const db = await openExisting(idb, name);
    if (!db) return null;
    try {
      return await fn(db);
    } finally {
      db.close();
    }
  }

  // Room ids known to the app.
  function listRoomIds(idb, name) {
    return withDb(async (db) => {
      if (!hasStores(db, [ROOMS])) return [];
      const keys = await req(db.transaction(ROOMS, "readonly").objectStore(ROOMS).getAllKeys());
      return keys.filter((k) => typeof k === "string");
    }, idb, name);
  }

  // Raw timeline events (row.content) and state events for one room.
  function readRoom(roomId, idb, name) {
    return withDb(async (db) => {
      if (!hasStores(db, [TIMELINE, STATE])) return { events: [], state: [] };
      const tx = db.transaction([TIMELINE, STATE], "readonly");
      const tl = tx.objectStore(TIMELINE);
      const st = tx.objectStore(STATE);
      const [rows, stateRows] = await Promise.all([
        tl.indexNames.contains(TIMELINE_BY_ROOM) ? req(tl.index(TIMELINE_BY_ROOM).getAll(roomId)) : [],
        st.indexNames.contains(STATE_BY_ROOM) ? req(st.index(STATE_BY_ROOM).getAll(roomId)) : [],
      ]);
      return {
        events: rows.map((r) => r && r.content).filter(Boolean),
        state: stateRows.map((r) => r && r.content).filter(Boolean),
      };
    }, idb, name);
  }

  const TIMELINE_BY_SEQ = "room_timeline@room_id|scope|parent_id|seq_id";

  // Newest `limit` main-timeline events of a room (newest first), read-only.
  function tailRoom(roomId, limit = 300, idb, name) {
    return withDb(async (db) => {
      if (!hasStores(db, [TIMELINE])) return [];
      const store = db.transaction(TIMELINE, "readonly").objectStore(TIMELINE);
      if (!store.indexNames.contains(TIMELINE_BY_SEQ)) return [];
      const index = store.index(TIMELINE_BY_SEQ);
      const range = IDBKeyRange.bound([roomId, "", "", -Infinity], [roomId, "", "", Infinity]);
      // Find the key `limit` rows from the end with one key-cursor jump, then read from there in a
      // single getAll. This takes 3 requests instead of a cursor step per row; each step is a separate
      // task, which made this read ~25 ms in a busy page.
      // getAll is issued inside the cursor's success handler, so it never depends on the
      // transaction surviving a promise hop.
      const rows = await new Promise((resolve, reject) => {
        let jumped = false;
        const readFrom = (from) => req(index.getAll(IDBKeyRange.bound(from, range.upper))).then(resolve, reject);
        const r = index.openKeyCursor(range, "prev");
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const cur = r.result;
          if (!cur) return jumped ? readFrom(range.lower) : resolve([]); // fewer than `limit` rows: read them all
          if (jumped || limit <= 1) return readFrom(cur.key);
          jumped = true;
          cur.advance(limit - 1);
        };
      });
      const out = [];
      for (let i = rows.length - 1; i >= 0 && out.length < limit; i--) if (rows[i] && rows[i].content) out.push(rows[i].content);
      return out;
    }, idb, name);
  }

  // User ids from the m.ignored_user_list account data (Reddit's block list).
  function readIgnoredUsers(idb, name) {
    return withDb(async (db) => {
      if (!hasStores(db, ["account_data"])) return [];
      const rows = await req(db.transaction("account_data", "readonly").objectStore("account_data").getAll());
      const ids = new Set();
      for (const r of rows) {
        if (!r || r.event_type !== "m.ignored_user_list") continue;
        const ev = r.content || {};
        const users = (ev.content && ev.content.ignored_users) || ev.ignored_users || {};
        for (const id of Object.keys(users)) ids.add(id);
      }
      return [...ids];
    }, idb, name);
  }

  BRC.redditStore = { NAME, openExisting, listRoomIds, readRoom, tailRoom, readIgnoredUsers };
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
