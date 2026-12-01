// Content-script entry point: wires the index, Reddit's cache, the history and
// action APIs, the room overlay and the fallback panel together.
(function (BRC) {
  "use strict";

  if (window.top !== window || document.getElementById("better-reddit-chat-overlay")) return;

  const store = new BRC.IndexStore();
  const index = new BRC.SearchIndex();
  let rooms = new Map();
  let roomSenders = new Map();
  let ignored = new Set();
  const hiddenByRoom = new Map(); // roomId -> Set of users whose content moderators removed
  let lastSync = 0;
  let syncing = null;
  let selfId = null;
  let lastRoomRead = null; // { roomId, events }: the cache read at room open, seeds the live tail

  function currentRoomId() {
    const m = /^\/chat\/room\/([^/]+)/.exec(location.pathname);
    if (!m) return null;
    try {
      return decodeURIComponent(m[1]);
    } catch {
      return null;
    }
  }
  BRC.currentRoomIdFromPath = currentRoomId;

  // The signed-in user's Matrix id: the access token's `aid` claim (t2_…), see FINDINGS.
  function selfUserId() {
    if (selfId) return selfId;
    try {
      const legacy = JSON.parse(localStorage.getItem("chat:matrix-user-id") || "null");
      if (typeof legacy === "string" && legacy) return (selfId = legacy);
      const token = BRC.readToken();
      const payload = token && JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      if (payload && typeof payload.aid === "string" && payload.aid.startsWith("t2_")) return (selfId = `@${payload.aid}:reddit.com`);
    } catch { /* unknown */ }
    return null;
  }

  function blockedFromApp() {
    const attr = document.querySelector("rs-app") && document.querySelector("rs-app").getAttribute("blockedusers");
    return attr ? attr.split(",").map((s) => s.trim()).filter(Boolean) : [];
  }

  async function refreshIgnored() {
    const fromCache = (await BRC.redditStore.readIgnoredUsers()) || [];
    ignored = new Set([...fromCache, ...blockedFromApp()]);
  }

  async function reloadIndex() {
    await index.load(store);
    rooms = await store.getRooms();
    // For unnamed rooms (DMs), label by the most active other senders.
    const self = selfUserId();
    const counts = new Map();
    for (const d of index.docs) {
      if (d.sender === self) continue;
      let c = counts.get(d.roomId);
      if (!c) counts.set(d.roomId, (c = new Map()));
      c.set(d.sender, (c.get(d.sender) || 0) + 1);
    }
    roomSenders = new Map([...counts].map(([r, c]) => [r, [...c].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s]) => s)]));
  }

  const bridgeNavigate = (path) => document.dispatchEvent(new CustomEvent("brc:navigate", { detail: path }));
  const roomPath = (roomId) => `/room/${encodeURIComponent(roomId)}`;

  // The main timeline only: thread replies live in Reddit's thread view, reached from the root's reply button.
  async function timelineOf(roomId) {
    return (await store.getMessages(roomId))
      .filter((m) => m.mainSeq !== undefined)
      .sort(BRC.compareTimeline);
  }

  const app = {
    currentRoomId,
    selfUserId,
    isBlocked: (userId, roomId = currentRoomId()) => ignored.has(userId) || !!(hiddenByRoom.get(roomId) && hiddenByRoom.get(roomId).has(userId)),

    // Pulls Reddit's local cache into the index (at most every 20 s), then reloads search data.
    // A full index reload reads every stored message (~0.3-0.7 s at 60k), so it only runs when
    // the cache was just ingested; live changes keep the index current in between.
    async sync() {
      if (syncing) return syncing;
      syncing = (async () => {
        let ingested = false;
        if (Date.now() - lastSync > 20000) {
          await BRC.ingestRedditCache(store);
          await refreshIgnored();
          lastSync = Date.now();
          ingested = true;
        }
        if (ingested || !index.loaded) await reloadIndex();
        return index.docs.length;
      })();
      try {
        return await syncing;
      } finally {
        syncing = null;
      }
    },

    search: (text, opts) => index.search(text, { ...opts, selfId: selfUserId() }),
    indexSize: () => index.docs.length,
    indexChanged: (change) => index.applyChanges(change),
    displayName: (userId) => index.displayName(userId),
    avatar: (userId) => { const u = index.users.get(userId); return (u && u.avatar) || null; },

    // Reddit's own message element is available (set by the page-world bridge on our host).
    nativeReady: () => !!(overlay && overlay.host.dataset.native === "ready"),
    rawEvents: (ids) => store.getRaw(ids),

    roomLabel(roomId) {
      const r = rooms.get(roomId);
      if (r && r.name) return r.name;
      const s = roomSenders.get(roomId);
      return s && s.length ? s.map((u) => index.displayName(u)).join(", ") : "Chat";
    },

    roomInfo: (roomId) => store.getRoom(roomId),

    // Main timeline for a room: Reddit's cache first, then everything we've stored.
    async timeline(roomId) {
      const data = await BRC.redditStore.readRoom(roomId);
      lastRoomRead = data ? { roomId, events: data.events } : null;
      if (data) {
        hiddenByRoom.set(roomId, BRC.hiddenUserIds([...data.state, ...data.events]));
        await BRC.ingestEvents(store, roomId, data.events, data.state);
      }
      if (!index.loaded) await reloadIndex();
      return timelineOf(roomId);
    },

    createLive: (roomId, onChange) => new BRC.LiveRoom(store, roomId, onChange, {
      // Events timeline() just ingested: the first tick then only picks up what changed since.
      seed: lastRoomRead && lastRoomRead.roomId === roomId ? lastRoomRead.events : null,
      // Settings › Debugging (localStorage "brc:debug"): logs each live tick's timing (numbers only).
      log: (() => { try { return localStorage.getItem("brc:debug") === "on"; } catch { return false; } })()
        ? (t) => console.debug(`[Scrollback] live tick @${Math.round(performance.now() / 100) / 10}s`, t) : null,
      onRaw: (events) => {
        const add = BRC.hiddenUserIds(events);
        if (!add.size) return;
        const set = hiddenByRoom.get(roomId) || new Set();
        for (const id of add) set.add(id);
        hiddenByRoom.set(roomId, set);
      },
    }),

    // Everything stored for a room, thread replies included (for export).
    roomMessages: (roomId) => store.getMessages(roomId),

    // Stored message counts for a room: main timeline and thread replies (no system events).
    async roomCounts(roomId) {
      let main = 0, replies = 0;
      // The in-memory index (no system events) when loaded; reading the store costs a full scan.
      for (const m of index.loaded ? index.docs.filter((d) => d.roomId === roomId) : await store.getMessages(roomId)) {
        if (m.kind === "system") continue;
        if (m.threadRoot) replies++; else main++;
      }
      return { main, replies };
    },

    // Stored timeline only (no cache read), for merging downloaded history.
    storedTimeline: (roomId) => timelineOf(roomId),

    // Every chat we know about, current first: Reddit's room list plus rooms already indexed.
    async allRoomIds(first) {
      const ids = new Set(first ? [first] : []);
      for (const id of (await BRC.redditStore.listRoomIds()) || []) ids.add(id);
      for (const id of (await store.getRooms()).keys()) ids.add(id);
      return [...ids];
    },

    // opts.mainTimeline: the room's main timeline if the caller already holds it; then messages
    // already in it don't count as new, and finding threads to fetch needs no full read.
    // r.grew: messages or thread replies arrived that the open view and the index lack, so they
    // must be reloaded (each reload reads every stored message, ~0.3-0.7 s at 60k).
    async backfill(roomId, opts, { reloadIndex: reload = true } = {}) {
      let isKnown;
      if (opts.mainTimeline) { const ids = new Set(opts.mainTimeline.map((m) => m.eventId)); isKnown = (id) => ids.has(id); }
      const r = await BRC.backfillRoom(store, roomId, { ...opts, isKnown });
      // Then the replies of every thread (the roots are in the main timeline now).
      const mainFetched = r.fetched;
      const mainGrew = r.grew;
      if (opts.onProgress) opts.onProgress({ phase: "main-done", fetched: mainFetched, grew: mainGrew });
      const t = await BRC.backfillThreads(store, roomId, {
        signal: opts.signal,
        mainTimeline: mainGrew ? undefined : opts.mainTimeline,
        onProgress: (p) => opts.onProgress && opts.onProgress({ ...p, fetched: mainFetched + p.fetched, phase: "threads" }),
      });
      r.fetched += t.fetched;
      r.mainGrew = mainGrew;
      r.grew = mainGrew || t.fetched > 0;
      if (reload && (r.grew || !index.loaded)) await reloadIndex();
      return r;
    },

    // In-app navigation through Reddit's own (in-memory) router, via the page-world bridge.
    navigate(roomId, eventId) {
      bridgeNavigate(eventId ? `${roomPath(roomId)}/event/${eventId}` : roomPath(roomId));
    },
    openThread(roomId, rootEventId) {
      bridgeNavigate(`${roomPath(roomId)}/event/${rootEventId}/thread`);
    },
    copyLink(roomId, eventId) {
      const url = `https://www.reddit.com/chat${roomPath(roomId)}/event/${eventId}`;
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => overlay.toast("Link copied"), () => overlay.toast(url));
    },

    actions: {
      async react(roomId, eventId, key) { await BRC.api.react(roomId, eventId, key); overlay.hurry(); },
      async unreact(roomId, reactionEventId) { await BRC.api.redact(roomId, reactionEventId); overlay.hurry(); },
      async deleteMessage(roomId, eventId) { await BRC.api.redact(roomId, eventId); overlay.hurry(); },
    },

    async reset() {
      await store.clear();
      lastSync = 0;
    },
  };

  let overlay, panel;

  function start() {
    overlay = new BRC.Overlay(app);
    panel = new BRC.Panel(app);
    BRC.overlay = overlay;
    BRC.panel = panel;
    refreshIgnored().catch(() => {});
    overlay.start();
    // Reddit's own icons (from the bundles this page loaded); originals until they arrive.
    BRC.icons.loadRedditIcons().then((changed) => {
      if (!changed) return;
      for (const host of [overlay.host, panel.host]) BRC.ui.refreshIcons(host.shadowRoot);
    }).catch(() => {});
    // The panel's tab is only offered when no room overlay is showing.
    setInterval(() => { if (!document.hidden) panel.setAvailable(!overlay.state.ok); }, 500);

    // Shortcuts (table in overlay.js). Capture phase, so they work from Reddit's composer too.
    document.addEventListener("keydown", (e) => {
      if (e.repeat || e.isComposing) return;
      const id = BRC.shortcuts.matchShortcut(e);
      if (!id) return;
      let handled;
      if (overlay.state.ok) handled = overlay.runShortcut(id, e);
      else if (id === "search") {
        // Chat home: the search panel. A second Ctrl+F inside it goes to the browser's find bar.
        handled = !(panel.isOpen && e.composedPath().includes(panel.host));
        if (handled) panel.open();
      }
      if (handled) { e.preventDefault(); e.stopPropagation(); }
    }, true);

    // Local echo for Reddit's composer. Capture-phase listeners run before Reddit's handlers,
    // so the text is still in the box; if Reddit empties it right after, it was sent (Enter
    // that picks an @mention leaves it) and we show it at once until the real event arrives.
    const composerOf = (path) => path.find((n) => n && n.tagName === "RS-MESSAGE-COMPOSER");
    const watchSend = (composer) => {
      const box = composer && composer.shadowRoot && composer.shadowRoot.querySelector("textarea");
      if (!box) return;
      const text = box.value.trim();
      overlay.hurry();
      if (!text) return;
      // Reddit may empty the box a little later (slower machines, Firefox): keep checking for a
      // while instead of once, and give up once the box holds other text (an @mention pick).
      const started = performance.now();
      const check = () => {
        const now = box.value.trim();
        if (!now) return overlay.echo(text);
        if (now === text && performance.now() - started < 1000) setTimeout(check, 60);
      };
      setTimeout(check, 40);
    };
    document.addEventListener("keydown", (e) => {
      if (!overlay.active || e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      const path = e.composedPath();
      if (path[0] && path[0].tagName === "TEXTAREA") watchSend(composerOf(path));
    }, true);
    document.addEventListener("click", (e) => {
      if (!overlay.active) return;
      const path = e.composedPath();
      const composer = composerOf(path);
      if (!composer) return;
      if (path.some((n) => n && n.classList && n.classList.contains("button-send"))) watchSend(composer);
      // GIF/sticker/upload picks: poll fast for the result. Not plain clicks into the text box.
      else if (path[0] && path[0].tagName !== "TEXTAREA" && path.some((n) => n && (n.tagName === "BUTTON" || n.tagName === "IMG" || (n.getAttribute && n.getAttribute("role") === "button")))) overlay.hurry();
    }, true);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})(globalThis.BRC || (globalThis.BRC = {}));
