// Live updates for one room, driven by Reddit's own sync: the app writes new
// events and in-place redeliveries (reactions, thread counts, deletions) into
// its IndexedDB cache, and we tail that cache read-only. No second sync
// connection is opened. See docs/FINDINGS.md ("Room view and live data").
(function (BRC) {
  "use strict";

  class LiveRoom {
    /**
     * @param store   IndexStore
     * @param roomId  room to follow
     * @param onChange ({ changed: records[], removed: eventIds[] }) => void
     */
    constructor(store, roomId, onChange, opts = {}) {
      this.store = store;
      this.roomId = roomId;
      this.onChange = onChange;
      this.idb = opts.idb;
      this.onRaw = opts.onRaw; // sees raw new/changed events (e.g. moderation events)
      this.log = opts.log; // (numbers) => void: per-tick timings, for diagnosing slowness
      this.tailSize = opts.tailSize || 300;
      this.intervalMs = opts.intervalMs || 1500;
      this.fastMs = opts.fastMs || 300;
      // Full re-read of the cached room at most this often. Time-based: counting ticks made it
      // every 6 s while polling fast after sends.
      this.fullMs = opts.fullMs || 60000;
      this.lastFull = -Infinity;
      this.lastFresh = Date.now(); // last time anything changed: the poll backs off when idle
      this.sigs = new Map();
      // Events the caller already ingested (the room-open read): the first tick skips them
      // instead of writing and re-applying the whole cache again.
      for (const ev of opts.seed || []) if (ev && ev.event_id) this.sigs.set(ev.event_id, BRC.eventSignature(ev));
      this.tick = 0;
      this.fastUntil = 0;
      this.timer = null;
      this.running = false;
      this.busy = false;
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.schedule(0);
    }

    stop() {
      this.running = false;
      clearTimeout(this.timer);
    }

    // Poll quickly for a few seconds, e.g. right after the user sends something. The first
    // poll waits `delay`: at the moment of sending, Reddit writes the outgoing message to the
    // same store, and our read transaction would make that write wait. The row lands about
    // 550 ms after Enter (FINDINGS), so nothing is missed by not reading at once.
    hurry(ms = 5000, delay = this.fastMs) {
      this.fastUntil = Date.now() + ms;
      if (this.running && !this.busy) { clearTimeout(this.timer); this.schedule(delay); }
    }

    schedule(ms) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.poll(), ms);
    }

    async poll() {
      if (!this.running) return;
      // A hidden tab has nobody to show changes to; the next visible tick does a full read.
      if (typeof document !== "undefined" && document.hidden) {
        this.lastFull = -Infinity;
        this.schedule(this.intervalMs * 2);
        return;
      }
      this.busy = true;
      try {
        // The first tick is a full read; the view ignores records it already shows unchanged.
        const full = Date.now() - this.lastFull >= this.fullMs;
        if (full) this.lastFull = Date.now();
        const t0 = performance.now();
        const r = await this.check(full);
        if (r.fresh) this.lastFresh = Date.now();
        if (this.log) this.log({ full, ms: Math.round(performance.now() - t0), read: r.read, fresh: r.fresh, known: this.sigs.size });
      } catch { /* transient; retry next tick */ }
      this.busy = false;
      this.tick++;
      // Idle for a minute: poll half as often (Firefox pays most for each IndexedDB open + read).
      const idle = Date.now() - this.lastFresh > 60000;
      if (this.running) this.schedule(Date.now() < this.fastUntil ? this.fastMs : idle ? this.intervalMs * 2 : this.intervalMs);
    }

    // Reads the tail (or the whole cached room) and ingests events that are new or changed.
    async check(full = false) {
      const rs = BRC.redditStore;
      let events;
      if (full) {
        const data = await rs.readRoom(this.roomId, this.idb);
        events = data ? data.events : [];
      } else {
        events = (await rs.tailRoom(this.roomId, this.tailSize, this.idb)) || [];
      }
      const fresh = [];
      for (const ev of events) {
        if (!ev || !ev.event_id) continue;
        const sig = BRC.eventSignature(ev);
        if (this.sigs.get(ev.event_id) === sig) continue;
        this.sigs.set(ev.event_id, sig);
        fresh.push(ev);
      }
      if (!fresh.length) return { changed: [], removed: [], read: events.length, fresh: 0 };
      if (this.onRaw) this.onRaw(fresh);
      await BRC.ingestEvents(this.store, this.roomId, fresh);
      const changed = [];
      for (const ev of fresh) {
        const rec = BRC.normalizeEvent(ev, this.roomId) || BRC.normalizeSystemEvent(ev, this.roomId);
        if (rec) changed.push(rec);
      }
      const removed = BRC.redactedIds(fresh);
      const result = { changed, removed, read: events.length, fresh: fresh.length };
      if ((changed.length || removed.length) && this.onChange) this.onChange(result);
      return result;
    }
  }

  BRC.LiveRoom = LiveRoom;
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
