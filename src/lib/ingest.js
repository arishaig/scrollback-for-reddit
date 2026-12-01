// Moves events into the extension index: from Reddit's local cache, and from
// the history API (backfill).
(function (BRC) {
  "use strict";

  const PAGE = 100;

  async function ingestEvents(store, roomId, events, state) {
    const records = [], raws = [];
    for (const ev of events) {
      const rec = BRC.normalizeEvent(ev, roomId) || BRC.normalizeSystemEvent(ev, roomId);
      if (rec) { records.push(rec); raws.push(ev); }
    }
    const removed = BRC.redactedIds(events);
    await store.putMessages(records, removed, raws);
    const all = [...(state || []), ...events];
    const users = BRC.memberNames(all.filter((e) => e && e.type === "m.room.member"));
    if (users.length) await store.putUsers(users);
    const name = BRC.roomName(state);
    const chatType = BRC.chatTypeOf(all);
    if (name || chatType) await store.updateRoom(roomId, { ...(name ? { name } : {}), ...(chatType ? { chatType } : {}) });
    return records.filter((r) => r.kind !== "system").length;
  }

  // Copies everything Reddit has cached locally into the index. Read-only on Reddit's side.
  async function ingestRedditCache(store, { idb, onProgress } = {}) {
    const rs = BRC.redditStore;
    const roomIds = (await rs.listRoomIds(idb)) || [];
    let total = 0;
    for (let i = 0; i < roomIds.length; i++) {
      const data = await rs.readRoom(roomIds[i], idb);
      if (data) total += await ingestEvents(store, roomIds[i], data.events, data.state);
      if (onProgress) onProgress({ rooms: i + 1, totalRooms: roomIds.length, messages: total });
    }
    return { rooms: roomIds.length, messages: total };
  }

  // Sorted, merged list of covered [lo, hi] seq intervals (inclusive).
  function addInterval(list, lo, hi) {
    const all = [...(list || []), [lo, hi]].sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const [a, b] of all) {
      const last = out[out.length - 1];
      if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
      else out.push([a, b]);
    }
    return out;
  }

  const covering = (list, seq) => (list || []).find(([lo, hi]) => lo <= seq && seq <= hi);

  function isComplete(room) {
    if (room.startSeq === undefined || room.newestSeen === undefined) return false;
    const iv = covering(room.covered, room.newestSeen);
    return !!iv && iv[0] <= room.startSeq;
  }

  function eventsParams(anchorSeq) {
    const p = anchorSeq !== undefined ? { seq: String(anchorSeq), before: String(PAGE - 1) } : { dir: "b", before: String(PAGE) };
    p.include = "timeline,state";
    return p;
  }

  /**
   * Pages backwards through a room's main timeline from the live end to the
   * start, storing every page in the index.
   *
   * Coverage is tracked as seq intervals recorded only from API pages (each
   * page is a contiguous range), never from Reddit's cache, which can hold
   * disjoint windows. Already-covered spans are skipped without requests, so
   * re-runs only fetch new messages and gaps, and cancelled runs resume.
   */
  async function backfillRoom(store, roomId, opts = {}) {
    const { signal, onProgress, delayMs = 300 } = opts;
    const reqOpts = { fetchFn: opts.fetchFn, storage: opts.storage, signal };
    let room = await store.getRoom(roomId);
    let anchor; // undefined = live end
    let fetched = 0;
    let pages = 0;
    // grew: a page held a message the caller didn't know (opts.isKnown(eventId)), or any page
    // at all when the caller can't tell.
    let grew = false;
    for (;;) {
      if (signal && signal.aborted) throw new BRC.ApiError("Cancelled", "aborted");
      const page = await BRC.api.events(roomId, eventsParams(anchor), reqOpts);
      const events = Array.isArray(page.events) ? page.events : [];
      await ingestEvents(store, roomId, events, Array.isArray(page.state) ? page.state : []);
      pages++;
      fetched += events.length;
      if (!grew) grew = events.length > 0 && (!opts.isKnown || events.some((ev) => { const rec = BRC.normalizeEvent(ev, roomId); return rec && !opts.isKnown(rec.eventId); }));

      let min, max;
      for (const ev of events) {
        const { mainSeq } = BRC.parseSeqId(ev && ev.seq_id);
        if (mainSeq === undefined) continue;
        if (min === undefined || mainSeq < min) min = mainSeq;
        if (max === undefined || mainSeq > max) max = mainSeq;
      }

      const patch = { lastBackfill: Date.now() };
      let next;
      if (anchor === undefined) {
        if (min === undefined) {
          // Empty room.
          Object.assign(patch, { newestSeen: 0, startSeq: 0, covered: addInterval(room.covered, 0, 0) });
        } else {
          Object.assign(patch, { newestSeen: max, covered: addInterval(room.covered, min, max) });
          next = min;
        }
      } else if (min === undefined || min >= anchor) {
        patch.startSeq = anchor; // nothing older exists
      } else {
        patch.covered = addInterval(room.covered, min, anchor);
        next = min;
      }
      room = await store.updateRoom(roomId, patch);

      // Skip spans covered by earlier runs.
      while (next !== undefined) {
        if (room.startSeq !== undefined && next <= room.startSeq) { next = undefined; break; }
        const iv = covering(room.covered, next);
        if (!iv || iv[0] >= next) break;
        next = iv[0];
      }
      if (next !== undefined && room.startSeq !== undefined && next <= room.startSeq) next = undefined;

      const complete = isComplete(room);
      room = await store.updateRoom(roomId, { reachedStart: complete });
      if (onProgress) onProgress({ pages, fetched, oldestSeq: next, reachedStart: complete });
      if (next === undefined) return { pages, fetched, grew, reachedStart: complete };
      anchor = next;
      await BRC.sleep(delayMs, signal);
    }
  }

  // The reply number of a thread event ("<root>.<n>" -> n), or undefined.
  function threadSeq(seqId) {
    const m = typeof seqId === "string" ? /\.(\d+)$/.exec(seqId) : null;
    return m ? Number(m[1]) : undefined;
  }

  /**
   * Downloads the replies of every thread in a room whose stored root says it has more
   * replies than we last fetched. Run after the main timeline is backfilled (the roots
   * come from it). Threads are paged like the main timeline, scoped by `parent=<root seq>`
   * (Reddit's own thread view sends the same). `room.threadSync` remembers, per root, the
   * reply count at the last fetch, so re-runs only touch threads that grew.
   * opts.mainTimeline: the room's main-timeline records, if already in memory.
   * onProgress({ threads, totalThreads, fetched }).
   */
  async function backfillThreads(store, roomId, opts = {}) {
    const { signal, onProgress, delayMs = 300 } = opts;
    const reqOpts = { fetchFn: opts.fetchFn, storage: opts.storage, signal };
    const room = await store.getRoom(roomId);
    const sync = { ...(room.threadSync || {}) };
    const roots = (opts.mainTimeline || await store.getMainTimeline(roomId))
      .filter((m) => m.thread && m.thread.count > 0 && m.mainSeq !== undefined && !((sync[m.eventId] || 0) >= m.thread.count))
      .sort((a, b) => b.mainSeq - a.mainSeq); // newest first
    let fetched = 0, threads = 0, requests = 0;
    for (const root of roots) {
      let anchor;
      for (;;) {
        if (signal && signal.aborted) throw new BRC.ApiError("Cancelled", "aborted");
        if (requests++) await BRC.sleep(delayMs, signal);
        const params = anchor === undefined ? { dir: "b", before: String(PAGE) } : { seq: String(anchor), before: String(PAGE - 1) };
        const page = await BRC.api.events(roomId, { parent: String(root.mainSeq), ...params, include: "timeline,state" }, reqOpts);
        const events = Array.isArray(page.events) ? page.events : [];
        await ingestEvents(store, roomId, events, Array.isArray(page.state) ? page.state : []);
        fetched += events.length;
        let min;
        for (const ev of events) {
          const n = threadSeq(ev && ev.seq_id);
          if (n !== undefined && (min === undefined || n < min)) min = n;
        }
        // A short page, the first reply, or no progress means we've reached the start.
        if (events.length < PAGE || min === undefined || min <= 1 || (anchor !== undefined && min >= anchor)) break;
        anchor = min;
      }
      sync[root.eventId] = root.thread.count;
      await store.updateRoom(roomId, { threadSync: sync });
      threads++;
      if (onProgress) onProgress({ threads, totalThreads: roots.length, fetched });
    }
    return { threads, fetched };
  }

  Object.assign(BRC, { backfillThreads, ingestEvents, ingestRedditCache, backfillRoom, eventsParams, addInterval, isComplete });
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
