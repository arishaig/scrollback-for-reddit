// In-memory search over the index. A linear scan over pre-folded text is
// ~10-30 ms per 100k messages, and supports substring/prefix matching
// without maintaining an inverted index.
(function (BRC) {
  "use strict";

  class SearchIndex {
    constructor() {
      this.docs = [];
      this.users = new Map();
      this.loaded = false;
    }

    async load(store) {
      const [messages, users] = await Promise.all([store.getMessages(), store.getUsers()]);
      this.users = users;
      this.docs = messages.filter((m) => m.kind !== "system").map((m) => this.toDoc(m));
      this.docs.sort((a, b) => b.ts - a.ts);
      this.loaded = true;
    }

    // Live updates: insert/replace changed records, drop removed ids (docs stay newest-first).
    applyChanges({ changed = [], removed = [] }) {
      if (!this.loaded) return;
      // docs is newest-first. Filtering the whole array (60k+ docs across rooms) for every live
      // change allocated a new array each time; redeliveries (reactions) are found by timestamp
      // and replaced in place, and only deletions still scan.
      if (removed.length) {
        const drop = new Set(removed);
        this.docs = this.docs.filter((d) => !drop.has(d.eventId));
      }
      for (const rec of changed) {
        let lo = 0, hi = this.docs.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (this.docs[mid].ts > rec.ts) lo = mid + 1; else hi = mid; }
        let at = -1;
        for (let i = lo; i < this.docs.length && this.docs[i].ts === rec.ts; i++) if (this.docs[i].eventId === rec.eventId) { at = i; break; }
        if (at < 0) {
          // The timestamp can differ from the stored one (rare): fall back to a scan.
          const j = this.docs.findIndex((d) => d.eventId === rec.eventId);
          if (j >= 0) this.docs.splice(j, 1);
        }
        if (rec.kind === "system") { if (at >= 0) this.docs.splice(at, 1); continue; }
        const doc = this.toDoc(rec);
        if (at >= 0) this.docs[at] = doc;
        else {
          lo = 0; hi = this.docs.length;
          while (lo < hi) { const mid = (lo + hi) >> 1; if (this.docs[mid].ts > doc.ts) lo = mid + 1; else hi = mid; }
          this.docs.splice(lo, 0, doc);
        }
      }
    }

    displayName(userId) {
      const u = this.users.get(userId);
      if (u && u.name) return u.name;
      const m = /^@([^:]+)/.exec(userId || "");
      return m ? m[1] : userId || "unknown";
    }

    toDoc(m) {
      const u = this.users.get(m.sender);
      const senderFold = BRC.fold([u && u.name, u && u.username, m.sender].filter(Boolean).join(" "));
      return { ...m, fold: BRC.fold(m.body), senderFold };
    }

    /**
     * @returns {{ results: object[], total: number, ms: number, query: object }}
     */
    search(text, { currentRoomId = null, allRooms = false, limit = 500, selfId = null } = {}) {
      const t0 = performance.now();
      const query = BRC.parseQuery(text);
      const scopeRoom = allRooms && !query.inHere ? null : currentRoomId;
      const results = [];
      let total = 0;
      if (!BRC.isEmptyQuery(query)) {
        for (const d of this.docs) {
          if (scopeRoom && d.roomId !== scopeRoom) continue;
          if (!BRC.matches(d, query, { selfId })) continue;
          total++;
          if (results.length < limit) results.push(d);
        }
      }
      return { results, total, ms: performance.now() - t0, query };
    }
  }

  BRC.SearchIndex = SearchIndex;
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
