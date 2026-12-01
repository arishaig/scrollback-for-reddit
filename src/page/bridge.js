// Runs in the page's own JS world ("world": "MAIN"). Two jobs that need Reddit's
// page objects, which the isolated content script can't touch:
//
// 1. Navigation: the chat app routes in memory (<rs-history mode="memory">), so
//    URL changes don't navigate it. Forwards `brc:navigate` (string path) to it.
// 2. Native rendering: fills `<brc-native data-raw="…">` slots in the extension's
//    timeline with Reddit's own <rs-timeline-event>, built from the raw event via
//    the app's Matrix client, so messages get every native feature (avatars,
//    hovercards, menus, reactions, previews, moderator tools). Only strings and
//    DOM attributes cross between worlds.
(function () {
  "use strict";

  const ALLOWED = /^\/room\/[^/?#]+(\/event\/[^/?#]+(\/thread)?)?$/;
  document.addEventListener("brc:navigate", (e) => {
    const path = typeof e.detail === "string" ? e.detail : "";
    if (!ALLOWED.test(path)) return;
    const history = document.querySelector("rs-history");
    if (history && typeof history.navigate === "function") history.navigate(path);
  });

  // Events Reddit's message element dispatches that only its timeline (or rs-room's
  // bindings on the timeline element) handle. Our slots aren't inside rs-timeline,
  // so they're re-dispatched there. (Found in the chat bundle; see docs/FINDINGS.md.)
  const FORWARD = ["open-delete-message-modal-event", "open-thread", "hovercard-block-action", "block-user",
    "send-timeline-telemetry", "pin-limit-reached", "remove-local-thread-reply"];

  const roomShadow = () => {
    const app = document.querySelector("rs-app");
    const room = app && app.shadowRoot && app.shadowRoot.querySelector("rs-room");
    return room && room.shadowRoot;
  };
  const timelineEl = () => { const sr = roomShadow(); return sr && sr.querySelector("rs-timeline"); };

  function client() {
    const tl = timelineEl();
    const c = tl && ((tl.roomController && tl.roomController.matrix && tl.roomController.matrix.client) || (tl.matrix && tl.matrix.client));
    return c && typeof c.getEventMapper === "function" ? c : null;
  }

  function toEvent(c, raw) {
    const room = c.getRoom(raw.room_id);
    const known = room && room.findEventById(raw.event_id);
    return known || c.getEventMapper()(raw);
  }

  // Distance from the top of the nearest scrolling ancestor's visible area.
  function visibleTop(node) {
    let p = node.parentElement;
    while (p && !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
    const top = node.getBoundingClientRect().top;
    return Math.max(0, Math.round(top - (p ? p.getBoundingClientRect().top : 0)));
  }

  // Reddit's <rs-timeline-event> leaks listeners: on connect it adds (synchronously) listeners on
  // the Matrix client, the room and its event object, and on disconnect it removes all but a few
  // (a client "event" listener, the event's "Event.replaced" / "Event.relationsCreated"). Each
  // leaked closure keeps the whole detached element alive (~0.17 MB measured 2026-11-03), and the
  // event object is the room's live one, shared by every element showing that message. Our rows are
  // re-created on every scroll re-render and every reaction or redelivery redraw, so over hours of
  // active chat thousands of dead elements piled up, each still called on every client event.
  // So while one of ours connects we record the listeners it adds to exactly those three objects
  // and, once it is detached, remove those. They are per-element closures (checked: never shared
  // between elements, never reused on re-connect). Removing one Reddit already removed is a no-op.
  // Only those instances are patched, and only for the synchronous connect: a global
  // EventTarget.prototype patch also intercepted Reddit's DOM listeners (hover) and window ones,
  // and broke the hover bar in Firefox.
  // Moving the overlay host re-connects every hosted element, so the overlay brackets each move
  // with brc:host-move-start / -end and the same recording runs for it.
  // ---- diagnostics (localStorage flags, read once per page load) ----------------------------
  // Both are set from Settings › Debugging.
  // "brc:debug" = "on": logs why a hosted message might not react to hover, page errors, and once a
  //   minute the listener bookkeeping.
  //   Only tag names, counts, states and code error messages; never message content.
  // "brc:leakfix" = "off": hosts Reddit's element without the listener tracking below, to tell
  //   whether the tracking is what breaks something.
  const flag = (k, v) => { try { return localStorage.getItem(k) === v; } catch { return false; } };
  const DEBUG = flag("brc:debug", "on");
  const LEAKFIX = !flag("brc:leakfix", "off");
  // Seconds since page load, so log lines can be matched to when something felt slow.
  const secs = () => Math.round(performance.now() / 100) / 10;
  const dlog = (what, data) => { if (DEBUG) console.debug(`[Scrollback] debug: ${what} @${secs()}s`, data); };
  // Error messages come from code, but a quoted value could in theory carry text: shorten quotes.
  const scrub = (s) => String(s == null ? "" : s).replace(/(["'`])(?:(?!\1)[^\n]){25,}?\1/g, "$1…$1").slice(0, 200);
  const stats = { rendered: 0, failed: 0, trackedAdds: 0, released: 0, patchSkipped: 0, errorsWhileTracking: 0 };
  let tracking = false;
  // Debugging on: responsiveness, summarised in the periodic line. Durations and event type names only.
  const perf = { stalls: 0, stallMs: 0, maxStall: 0, renders: 0, renderMs: 0, maxRender: 0, slowInputs: 0, maxInput: null };
  if (DEBUG) {
    dlog("bridge loaded", { leakFix: LEAKFIX });
    // Heartbeat: a 50 ms timer that fires late means the main thread (shared by Reddit, the page and
    // us) was busy that long. Firefox has no long-task API. Hidden tabs throttle timers, so skip them.
    let last = performance.now();
    setInterval(() => {
      const now = performance.now(), late = now - last - 50;
      last = now;
      if (document.visibilityState !== "visible" || late < 50) return;
      perf.stalls++; perf.stallMs += late; perf.maxStall = Math.max(perf.maxStall, late);
      if (late >= 250) dlog("main thread stalled", { ms: Math.round(late) });
    }, 50);
    // Event Timing: how long from a key press or click until the next frame was painted.
    try {
      if ((PerformanceObserver.supportedEntryTypes || []).includes("event")) {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            perf.slowInputs++;
            if (!perf.maxInput || e.duration > perf.maxInput.ms) perf.maxInput = { type: e.name, ms: Math.round(e.duration) };
            if (e.duration >= 200) dlog("slow input", { type: e.name, ms: Math.round(e.duration),
              waited: Math.round(e.processingStart - e.startTime), handlers: Math.round(e.processingEnd - e.processingStart),
              toPaint: Math.round(e.startTime + e.duration - e.processingEnd) });
          }
        }).observe({ type: "event", durationThreshold: 104 });
      } else dlog("event timing unsupported", {});
    } catch (e) { dlog("event timing unavailable", { message: scrub(e && e.message) }); }
    window.addEventListener("error", (e) => {
      if (tracking) stats.errorsWhileTracking++;
      dlog("page error", { message: scrub(e.message), file: scrub(e.filename).slice(0, 80), line: e.lineno, col: e.colno, duringTracking: tracking });
    }, true);
    window.addEventListener("unhandledrejection", (e) => {
      const r = e.reason;
      dlog("unhandled rejection", { name: r && r.name, message: scrub(r && r.message), duringTracking: tracking });
    });
  }

  const owned = []; // { els, adds: [[target, type, fn, options]], regAdds: [[emitter, name, fn]] }

  // The client also keeps its own listener registry (Map name -> Set), which holds a reference too.
  function registrySnapshot(emitter) {
    const reg = emitter && emitter.listenerRegistry;
    if (!(reg instanceof Map)) return null;
    const snap = new Map();
    for (const [name, fns] of reg) if (fns instanceof Set) snap.set(name, new Set(fns));
    return snap;
  }

  function registryAdds(emitter, before) {
    const adds = [];
    for (const [name, fns] of emitter.listenerRegistry) {
      if (!(fns instanceof Set)) continue;
      const old = before.get(name);
      for (const fn of fns) if (!old || !old.has(fn)) adds.push([emitter, name, fn]);
    }
    return adds;
  }

  // Starts recording listeners added to `targets` (patched per instance); the returned function
  // stops and returns what was added: { adds, regAdds }.
  function beginTracking(c, targets) {
    const adds = [], patched = [];
    for (const t of new Set(targets)) {
      if (!t || typeof t.addEventListener !== "function") continue;
      if (Object.prototype.hasOwnProperty.call(t, "addEventListener")) { stats.patchSkipped++; continue; }
      const add = t.addEventListener;
      t.addEventListener = function (type, fn, options) {
        if (fn) adds.push([t, type, fn, options]);
        return add.call(this, type, fn, options);
      };
      patched.push(t);
    }
    const before = registrySnapshot(c);
    tracking = true;
    return () => {
      tracking = false;
      for (const t of patched) delete t.addEventListener;
      stats.trackedAdds += adds.length;
      return { adds, regAdds: before ? registryAdds(c, before) : [] };
    };
  }

  const roomOf = (c, ev) => {
    const id = ev && (typeof ev.getRoomId === "function" ? ev.getRoomId() : ev.event && ev.event.room_id);
    return id && typeof c.getRoom === "function" ? c.getRoom(id) : null;
  };

  // Files listeners to remove once all of `els` are detached.
  function own(els, { adds, regAdds }) {
    if (adds.length || regAdds.length) owned.push({ els, adds, regAdds });
  }

  function release(o, keep) {
    stats.released += o.adds.length + o.regAdds.length;
    for (const [emitter, name, fn] of o.regAdds) { if (keep && keep.has(fn)) continue; try { emitter.removeListener(name, fn); } catch { /* gone */ } }
    for (const [target, type, fn, options] of o.adds) { if (keep && keep.has(fn)) continue; try { target.removeEventListener(type, fn, options); } catch { /* gone */ } }
  }

  function connectTracked(slot, el, c) {
    if (!LEAKFIX) { slot.replaceChildren(el); return; }
    const stop = beginTracking(c, [c, roomOf(c, el.event), el.event]);
    let added;
    try {
      slot.replaceChildren(el);
    } finally {
      added = stop();
    }
    own([el], added);
  }

  const hostedElements = () => {
    const sr = roomShadow(), host = sr && sr.getElementById("better-reddit-chat-overlay");
    return host && host.shadowRoot ? [...host.shadowRoot.querySelectorAll("rs-timeline-event")] : [];
  };

  let moving = null;
  document.addEventListener("brc:host-move-start", () => {
    dlog("host move", { hosted: hostedElements().length });
    if (!LEAKFIX) return;
    const c = client();
    if (!c || moving) return;
    const els = hostedElements();
    if (!els.length) return;
    const events = els.map((el) => el.event);
    moving = { els, stop: beginTracking(c, [c, ...events, ...events.map((ev) => roomOf(c, ev))]) };
  });
  document.addEventListener("brc:host-move-end", () => {
    if (!moving) return;
    const { els, stop } = moving;
    moving = null;
    const added = stop();
    // The moved elements just re-connected and Reddit added a new set of listeners for them, so
    // what earlier connects left behind is stale: release it now, keeping anything re-added.
    const moved = new Set(els);
    const keep = new Set([...added.adds.map((a) => a[2]), ...added.regAdds.map((a) => a[2])]);
    for (let i = owned.length - 1; i >= 0; i--) {
      if (owned[i].els.every((el) => moved.has(el))) { release(owned[i], keep); owned.splice(i, 1); }
    }
    own(els, added);
  });

  function sweepListeners() {
    for (let i = owned.length - 1; i >= 0; i--) {
      const o = owned[i];
      if (o.els.some((el) => el.isConnected)) continue;
      release(o);
      owned.splice(i, 1);
    }
  }

  function render(slot) {
    if (slot.dataset.state) return;
    const c = client();
    if (!c || !customElements.get("rs-timeline-event")) { slot.dataset.state = "failed"; return; }
    try {
      const raw = JSON.parse(slot.dataset.raw || "null");
      if (!raw || !raw.event_id) throw new Error("no event");
      const el = document.createElement("rs-timeline-event");
      el.event = toEvent(c, raw);
      el.compact = slot.dataset.compact === "1";
      // The message menu opens its reaction picker upward only when the element's offsetTop
      // (its position in Reddit's list) leaves room above; otherwise it drops down. Here the
      // offsetParent is our row, so offsetTop is ~0 and the picker would always drop down,
      // past the bottom of the list and under the composer. Report the position within the
      // visible scroller instead, which is what that check means.
      Object.defineProperty(el, "offsetTop", { configurable: true, get: () => visibleTop(el) });
      const t0 = performance.now();
      connectTracked(slot, el, c);
      const took = performance.now() - t0;
      perf.renders++; perf.renderMs += took; perf.maxRender = Math.max(perf.maxRender, took);
      slot.dataset.state = "done";
      stats.rendered++;
    } catch (e) {
      slot.dataset.state = "failed";
      stats.failed++;
      dlog("render failed", { name: e && e.name, message: scrub(e && e.message) });
    }
  }

  let attachedTo = null, observer = null;

  function attach() {
    const sr = roomShadow();
    const host = sr && sr.getElementById("better-reddit-chat-overlay");
    const root = host && host.shadowRoot;
    if (host) {
      const state = client() && customElements.get("rs-timeline-event") ? "ready" : "unavailable";
      if (host.dataset.native !== state) host.dataset.native = state;
    }
    if (!root || root === attachedTo) return;
    if (observer) observer.disconnect();
    attachedTo = root;
    observer = new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.tagName === "BRC-NATIVE") render(n);
        else if (n.querySelectorAll) n.querySelectorAll("brc-native:not([data-state])").forEach(render);
      }
    });
    observer.observe(root, { childList: true, subtree: true });
    if (DEBUG) root.addEventListener("pointerover", hoverDiag, true);
    root.querySelectorAll("brc-native:not([data-state])").forEach(render);
    for (const type of FORWARD) {
      root.addEventListener(type, (e) => {
        if (e.__brcForwarded) return;
        const tl = timelineEl();
        if (!tl) return;
        e.stopPropagation();
        const copy = new CustomEvent(type, { detail: e.detail, bubbles: true, composed: true });
        copy.__brcForwarded = true;
        tl.dispatchEvent(copy);
      });
    }
  }

  // ---- hover diagnostics (brc:debug) ------------------------------------------------------------
  // Hovering one of our hosted messages logs whether the pointer reaches Reddit's element, whether
  // its own mouseenter fires, and whether its action buttons (the hover bar) get drawn.
  const lastHoverLog = new WeakMap();
  const tagOf = (n) => (n.tagName ? n.tagName.toLowerCase() + (n.classList && n.classList.length ? "." + [...n.classList].slice(0, 2).join(".") : "") : String(n.nodeName));
  function shadowTags(el) {
    const tags = [];
    const walk = (root) => { for (const n of root.querySelectorAll("*")) { tags.push(n.tagName.toLowerCase()); if (n.shadowRoot) walk(n.shadowRoot); } };
    if (el.shadowRoot) walk(el.shadowRoot);
    return tags;
  }
  function hitChain(x, y) {
    const chain = [];
    let root = document, n = root.elementFromPoint(x, y);
    for (let i = 0; n && i < 12; i++) {
      chain.push(tagOf(n));
      if (!n.shadowRoot) break;
      const inner = n.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === n) break;
      n = inner;
    }
    return chain.join(" > ");
  }
  // All elements in el's shadow tree (nested shadow roots included).
  function shadowElements(el) {
    const out = [];
    const walk = (root) => { for (const n of root.querySelectorAll("*")) { out.push(n); if (n.shadowRoot) walk(n.shadowRoot); } };
    if (el.shadowRoot) walk(el.shadowRoot);
    return out;
  }
  const up = (n) => n.parentElement || (n.getRootNode && n.getRootNode().host) || null;
  const box = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });

  // Where Reddit's drawn hover bar (its *-action buttons) is, and what could hide it: styled
  // ancestors (opacity, visibility, display, transform, clip), clipping scroll containers, and
  // what's on top at its centre. Tag names, numbers and style values only.
  function barDiag(el) {
    const acts = shadowElements(el).filter((n) => n.tagName.toLowerCase().endsWith("-action"));
    const rects = acts.map((n) => n.getBoundingClientRect()).filter((r) => r.width || r.height);
    if (!rects.length) return { actions: acts.length, allZeroSize: true, firstActionDisplay: acts[0] && getComputedStyle(acts[0]).display };
    const u = rects.reduce((a, r) => ({ l: Math.min(a.l, r.left), t: Math.min(a.t, r.top), r: Math.max(a.r, r.right), b: Math.max(a.b, r.bottom) }), { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity });
    const union = { x: Math.round(u.l), y: Math.round(u.t), w: Math.round(u.r - u.l), h: Math.round(u.b - u.t) };
    const styled = [], clips = [];
    for (let n = acts[0]; n && n !== document.documentElement; n = up(n)) {
      const s = getComputedStyle(n);
      const odd = {};
      if (s.opacity !== "1") odd.opacity = s.opacity;
      if (s.visibility !== "visible") odd.visibility = s.visibility;
      if (s.display === "none" || s.display === "contents" && n === acts[0]) odd.display = s.display;
      if (s.transform && s.transform !== "none") odd.transform = s.transform.slice(0, 60);
      if (s.clipPath && s.clipPath !== "none") odd.clipPath = s.clipPath.slice(0, 40);
      if (s.position === "fixed" || s.position === "absolute") odd.position = s.position;
      if (s.zIndex && s.zIndex !== "auto") odd.zIndex = s.zIndex;
      if (s.contain && s.contain !== "none") odd.contain = s.contain;
      if (Object.keys(odd).length) styled.push({ tag: tagOf(n), ...odd });
      if (/(hidden|clip|auto|scroll)/.test(s.overflowX + s.overflowY)) {
        const r = n.getBoundingClientRect();
        const inside = u.l >= r.left - 1 && u.r <= r.right + 1 && u.t >= r.top - 1 && u.b <= r.bottom + 1;
        clips.push({ tag: tagOf(n), overflow: `${s.overflowX}/${s.overflowY}`, box: box(r), barInside: inside });
      }
    }
    const cx = Math.round((u.l + u.r) / 2), cy = Math.round((u.t + u.b) / 2);
    const elBox = box(el.getBoundingClientRect());
    return { actions: acts.length, bar: union, element: elBox, viewport: { w: innerWidth, h: innerHeight },
      barColor: getComputedStyle(acts[0]).color, topmostAtBarCentre: hitChain(cx, cy), styledAncestors: styled.slice(0, 12), clippingAncestors: clips.slice(0, 8) };
  }

  function hoverDiag(e) {
    const el = e.composedPath().find((n) => n && n.tagName === "RS-TIMELINE-EVENT");
    const row = e.composedPath().find((n) => n && n.classList && n.classList.contains("msg"));
    const key = el || row;
    if (!key || performance.now() - (lastHoverLog.get(key) || 0) < 3000) return;
    lastHoverLog.set(key, performance.now());
    if (!el) {
      dlog("hover on a row without Reddit's element", { rowNative: row && row.querySelector("brc-native") ? row.querySelector("brc-native").dataset.state || "pending" : "no slot", hit: hitChain(e.clientX, e.clientY) });
      return;
    }
    let mouseenter = false;
    el.addEventListener("mouseenter", () => { mouseenter = true; }, { once: true });
    const actions = () => shadowTags(el).filter((t) => t.endsWith("-action"));
    const before = actions().length;
    setTimeout(() => {
      const cs = getComputedStyle(el), after = actions();
      const bar = after.length ? barDiag(el) : null;
      dlog("hover", {
        mouseenterFired: mouseenter,
        actionButtonsBefore: before,
        actionButtonsAfter: after.length,
        reactionButton: after.includes("rs-timeline-event-reaction-picker-action"),
        shadowTags: shadowTags(el).length,
        hit: hitChain(e.clientX, e.clientY),
        pointerEvents: cs.pointerEvents, visibility: cs.visibility, display: cs.display,
        connected: el.isConnected, hasEvent: !!el.event, tracked: owned.some((o) => o.els.includes(el)),
        leakFix: LEAKFIX, stats: { ...stats },
      });
      if (bar) dlog("hover bar drawn: where it is and what may hide it", bar);
    }, 500);
  }

  // The overlay (and Reddit's room view) come and go with navigation; re-check cheaply.
  setInterval(() => { if (!document.hidden) { attach(); sweepListeners(); } }, 500);
  // Debugging on: once a minute, log listener bookkeeping, DOM sizes and the responsiveness summary
  // (numbers only), so a long session shows whether anything grows and when the page got slow.
  setInterval(() => {
    if (!DEBUG) return;
    const c = client(), reg = c && c.listenerRegistry;
    const clientListeners = reg instanceof Map ? [...reg.values()].reduce((n, v) => n + (v instanceof Set ? v.size : 0), 0) : null;
    const sr = roomShadow(), host = sr && sr.getElementById("better-reddit-chat-overlay");
    const ours = host && host.shadowRoot, tl = sr && sr.querySelector("rs-timeline");
    const r = (n) => Math.round(n);
    console.debug(`[Scrollback] bridge @${secs()}s`, { trackedBatches: owned.length, clientListeners,
      hosted: ours ? ours.querySelectorAll("rs-timeline-event").length : 0,
      ourRows: ours ? ours.querySelectorAll(".msg").length : 0, ourNodes: ours ? ours.querySelectorAll("*").length : 0,
      redditRows: tl && tl.shadowRoot ? tl.shadowRoot.querySelectorAll("rs-timeline-event").length : null,
      lastMinute: { stalls: perf.stalls, stallMs: r(perf.stallMs), maxStall: r(perf.maxStall),
        renders: perf.renders, renderMs: r(perf.renderMs), maxRender: r(perf.maxRender),
        slowInputs: perf.slowInputs, maxInput: perf.maxInput } });
    Object.assign(perf, { stalls: 0, stallMs: 0, maxStall: 0, renders: 0, renderMs: 0, maxRender: 0, slowInputs: 0, maxInput: null });
  }, 60000);
  attach();
})();
