// Shared UI foundation: styles, DOM helpers, media URLs and the virtual list.
// Message text is only ever inserted with textContent / createTextNode.
(function (BRC) {
  "use strict";

  const CSS = `
:host { all: initial; }
:host {
  --bg: #ffffff; --bg-2: #f4f5f7; --bg-3: #e9ebee; --fg: #1a1a1b; --fg-2: #576f76; --line: #e0e3e6;
  --accent: #d93a00; --accent-fg: #ffffff; --hl: #ffe08a; --hl-fg: #1a1a1b; --flash: #fff4cc; --mine: #fff1eb;
  --shadow: 0 8px 32px rgba(0,0,0,.18);
  color-scheme: light; /* all:initial drops the page value; Reddit's own buttons take their default text color from it */
  font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg);
}
@media (prefers-color-scheme: dark) {
  :host(:not([data-scheme])) {
    color-scheme: dark;
    --bg: #0e1113; --bg-2: #1a1f23; --bg-3: #252b30; --fg: #d7dadc; --fg-2: #8b9396; --line: #2b3236;
    --accent: #ff6534; --accent-fg: #1a1a1b; --hl: #8a6d00; --hl-fg: #ffffff; --flash: #3a3200; --mine: #3a2018;
    --shadow: 0 8px 32px rgba(0,0,0,.5);
  }
}
:host([data-scheme="dark"]) {
    color-scheme: dark;
    --bg: #0e1113; --bg-2: #1a1f23; --bg-3: #252b30; --fg: #d7dadc; --fg-2: #8b9396; --line: #2b3236;
    --accent: #ff6534; --accent-fg: #1a1a1b; --hl: #8a6d00; --hl-fg: #ffffff; --flash: #3a3200; --mine: #3a2018;
    --shadow: 0 8px 32px rgba(0,0,0,.5);
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
button { font: inherit; color: inherit; cursor: pointer; }
a { color: var(--accent); }
progress { width: 100%; height: 6px; }
.icon { width: 1.15em; height: 1.15em; flex: none; vertical-align: -0.2em; }
.icon-btn { border: 0; background: transparent; padding: 4px 8px; border-radius: 6px; color: var(--fg-2); display: inline-flex; align-items: center; gap: 6px; }
.icon-btn .icon { width: 16px; height: 16px; }
.icon-btn:hover, .icon-btn[aria-pressed="true"] { background: var(--bg-2); color: var(--fg); }
.primary { border: 0; background: var(--accent); color: var(--accent-fg); padding: 6px 12px; border-radius: 8px; font-weight: 600; }
.primary[disabled] { opacity: .5; cursor: default; }
.secondary { border: 1px solid var(--line); background: var(--bg); padding: 5px 10px; border-radius: 8px; font-size: 12px; }
.hint, .status { font-size: 12px; color: var(--fg-2); }
.hint code { background: var(--bg-2); padding: 0 4px; border-radius: 4px; font-size: 11px; }
.status.error { color: var(--accent); }
.controls { padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; border-bottom: 1px solid var(--line); }
.row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
input[type="search"] { font: inherit; color: var(--fg); background: var(--bg-2); border: 1px solid var(--line); border-radius: 8px; padding: 7px 10px; min-width: 0; flex: 1; }
input:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
.seg { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.seg button { border: 0; background: transparent; padding: 4px 10px; color: var(--fg-2); font-size: 12px; }
.seg button[aria-pressed="true"] { background: var(--bg-2); color: var(--fg); font-weight: 600; }
.scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: auto; }
.empty { padding: 32px 16px; text-align: center; color: var(--fg-2); }
.meta { font-size: 12px; color: var(--fg-2); display: flex; gap: 6px; flex-wrap: wrap; align-items: baseline; }
.meta .who { color: var(--fg); font-weight: 600; }
.meta .room { color: var(--accent); }
.badge { font-size: 10px; border: 1px solid var(--line); border-radius: 4px; padding: 0 4px; }
.body { margin-top: 2px; white-space: pre-wrap; overflow-wrap: anywhere; }
mark { background: var(--hl); color: var(--hl-fg); border-radius: 2px; }

/* search results */
.result { padding: 10px 12px; border-bottom: 1px solid var(--line); cursor: pointer; }
.mini-avatar { width: 18px; height: 18px; border-radius: 50%; object-fit: cover; vertical-align: -4px; margin-right: 2px; background: var(--bg-3); }
.result:hover, .result:focus-visible { background: var(--bg-2); outline: none; }
.more { margin: 12px auto; display: block; }

/* timeline */
/* No layout/paint containment here: it would make each block the containing block for
   position:fixed descendants and trap Reddit's full-screen image preview inside it. */
.blk { contain: style; flex: none; }
.reader-wrap { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
/* Short chats sit at the bottom, next to the composer. */
.reader-wrap > .scroll { display: flex; flex-direction: column; }
.reader-wrap > .scroll::before { content: ""; flex: 1 0 auto; }
.msg { position: relative; padding: 2px 16px 2px 64px; }
.msg > .avatar { position: absolute; left: 16px; top: 8px; width: 32px; height: 32px; border-radius: 50%; object-fit: cover; background: var(--bg-3); }
.msg > .avatar.letter { display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700; color: var(--fg-2); }
/* Scroll anchoring must pick a row, not its insides: a row's light content is hidden when
   Reddit's element replaces it, which would otherwise drop the anchor and let the view jump. */
.msg > *, .day { overflow-anchor: none; }
/* Upgraded rows: Reddit's own element replaces the light rendering. */
brc-native { display: block; }
/* Reddit's element defaults to display:inline here (its own list makes it a block). Its hover bar is
   absolutely positioned against it; Firefox resolves that against an inline split around block
   content as a zero-width box at the line start, so the bar landed under the room list. */
brc-native > rs-timeline-event { display: block; }
brc-native[data-state="failed"] { display: none; }
/* Until the bridge has filled it, the slot must not add height under the light content. */
brc-native:not([data-state]) { position: absolute; left: 0; right: 0; top: 0; visibility: hidden; pointer-events: none; }
.msg:has(> brc-native[data-state="done"]) { padding: 0; }
.msg:has(> brc-native[data-state="done"]):hover { background: transparent; }
.msg:has(> brc-native[data-state="done"]) > :not(brc-native) { display: none !important; }
.msg:hover { background: var(--bg-2); }
.msg.flash { background: var(--flash); transition: background 1.5s; }
.msg .meta { margin-top: 8px; }
.msg.cont .meta { display: none; }
.msg.gone { display: none; }
.msg.sys { padding: 6px 16px; text-align: center; font-size: 12px; color: var(--fg-2); }
.msg.sys:hover { background: transparent; }
.msg.pending { opacity: .6; }
.msg.pending.failed { opacity: 1; }
.msg.pending .state { font-size: 11px; color: var(--fg-2); }
.msg.pending.failed .state { color: var(--accent); }
.day { text-align: center; font-size: 11px; color: var(--fg-2); padding: 10px 4px 2px; }
.date-pill, .new-pill {
  position: absolute; left: 50%; transform: translateX(-50%); z-index: 2;
  border: 1px solid var(--line); background: var(--bg); color: var(--fg); box-shadow: var(--shadow);
  border-radius: 999px; padding: 3px 12px; font-size: 12px; font-weight: 600;
}
.date-pill { top: 8px; opacity: 0; pointer-events: none; transition: opacity .25s; }
.date-pill.show { opacity: 1; pointer-events: auto; }
.date-pill:hover, .new-pill:hover { color: var(--accent); }
.new-pill { bottom: 12px; display: inline-flex; align-items: center; gap: 4px; }
.new-pill.has-new { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
.media { margin-top: 4px; position: relative; display: inline-block; max-width: 100%; border-radius: 8px; overflow: hidden; background: var(--bg-3); cursor: zoom-in; border: 0; padding: 0; }
.media img { display: block; width: 100%; height: 100%; object-fit: contain; }
.media.sticker { background: transparent; }
.media .veil { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.35); color: #fff; font-size: 12px; font-weight: 600; }
.reactions { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
.chip { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--line); background: var(--bg); border-radius: 999px; padding: 1px 8px 1px 4px; font-size: 12px; }
.chip img { width: 18px; height: 18px; }
.chip.mine { border-color: var(--accent); background: var(--mine); }
.collapsed { margin-top: 2px; border: 1px dashed var(--line); background: transparent; color: var(--fg-2); border-radius: 8px; padding: 4px 10px; font-size: 12px; }
.collapsed:hover { color: var(--fg); }
.thread-btn { margin-top: 4px; border: 0; background: transparent; color: var(--accent); font-size: 12px; font-weight: 600; padding: 2px 0; }
.thread-btn:hover { text-decoration: underline; }
.actions-bar { position: absolute; right: 12px; top: -14px; display: none; gap: 2px; align-items: center; z-index: 1;
  background: var(--bg); border: 1px solid var(--line); border-radius: 10px; padding: 2px 4px; box-shadow: var(--shadow); }
.msg:hover .actions-bar, .msg:focus-within .actions-bar { display: flex; }
.actions-bar button { border: 0; background: transparent; border-radius: 6px; padding: 2px 4px; font-size: 12px; color: var(--fg-2); display: inline-flex; align-items: center; }
.actions-bar button:hover { background: var(--bg-2); color: var(--fg); }
.actions-bar img { width: 20px; height: 20px; }
.actions-bar .icon { width: 16px; height: 16px; }
.actions-bar button { padding: 4px; }
.file-link { display: inline-flex; align-items: center; gap: 6px; }
.picker { position: absolute; z-index: 5; width: 288px; max-height: 260px; overflow-y: auto; display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px;
  background: var(--bg); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); padding: 6px; }
.picker button { border: 0; background: transparent; border-radius: 6px; padding: 3px; }
.picker button:hover { background: var(--bg-2); }
.picker img { width: 28px; height: 28px; }

/* calendar */
.calendar { position: absolute; top: 8px; right: 8px; left: 8px; max-width: 320px; margin: 0 auto; z-index: 3;
  background: var(--bg); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); padding: 10px; }
.cal-head { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
.cal-head select { flex: 1; font: inherit; color: var(--fg); background: var(--bg-2); border: 1px solid var(--line); border-radius: 8px; padding: 4px 6px; }
.cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; text-align: center; }
.cal-grid .dow { font-size: 10px; color: var(--fg-2); padding: 2px 0; }
.cal-grid button { border: 0; background: transparent; border-radius: 6px; padding: 5px 0; font-size: 12px; position: relative; }
.cal-grid button:not([disabled]) { font-weight: 650; }
.cal-grid button:not([disabled]):hover { background: var(--bg-2); color: var(--accent); }
.cal-grid button[disabled] { color: var(--fg-2); opacity: .45; cursor: default; }
.cal-grid button[aria-current="date"] { outline: 2px solid var(--accent); outline-offset: -2px; }
.cal-grid button .dot { position: absolute; left: 50%; bottom: 1px; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: var(--accent); }
.cal-foot { display: flex; gap: 6px; margin-top: 8px; }

/* links & media */
.att { display: flex; gap: 10px; padding: 8px 12px; border-bottom: 1px solid var(--line); cursor: pointer; align-items: flex-start; }
.att:hover, .att:focus-visible { background: var(--bg-2); outline: none; }
.att .kind { flex: none; width: 52px; text-align: center; font-size: 10px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase;
  border: 1px solid var(--line); border-radius: 6px; padding: 4px 0; color: var(--fg-2); }
.att .kind.link { color: var(--accent); }
.att .thumb { flex: none; width: 52px; height: 52px; border-radius: 6px; object-fit: cover; background: var(--bg-3); }
.att .main { min-width: 0; flex: 1; }
.att .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.att .host { font-weight: 600; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip-toggle, .chip-clear { border: 1px solid var(--line); background: var(--bg); border-radius: 999px; padding: 3px 10px; font-size: 12px; color: var(--fg-2); }
.chip-toggle[aria-pressed="true"] { border-color: var(--accent); background: var(--mine); color: var(--fg); font-weight: 600; }
.chip-clear { border-style: dashed; }
.controls select { font: inherit; font-size: 12px; color: var(--fg); background: var(--bg-2); border: 1px solid var(--line); border-radius: 8px; padding: 3px 6px; max-width: 60%; }
.media-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; padding: 2px 8px; }
.tile { position: relative; aspect-ratio: 1; border: 0; padding: 0; border-radius: 6px; overflow: hidden; background: var(--bg-3); cursor: pointer; }
.tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
.tile:hover img, .tile:focus-visible img { opacity: .85; }
.tile-kind { font-size: 11px; color: var(--fg-2); text-transform: uppercase; }
.tile-badge { position: absolute; right: 4px; bottom: 4px; background: rgba(0,0,0,.65); color: #fff; border-radius: 4px; padding: 2px 4px; display: inline-flex; }
.tile-badge .icon { width: 14px; height: 14px; }

/* overlay + panel chrome */
.toast { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 6; background: var(--fg); color: var(--bg);
  border-radius: 8px; padding: 6px 12px; font-size: 12px; box-shadow: var(--shadow); max-width: 90%; }
.lightbox { position: fixed; inset: 0; z-index: 7; background: rgba(0,0,0,.85); display: flex; align-items: center; justify-content: center; cursor: zoom-out; }
.lightbox img { max-width: 92vw; max-height: 92vh; }
`;

  const el = (tag, props = {}, ...children) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k === "style" && typeof v === "object") Object.assign(n.style, v);
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, "");
      else if (v !== false && v != null) n.setAttribute(k, v);
    }
    for (const c of children) if (c != null && c !== false) n.append(c);
    return n;
  };

  // "From" filter options: Anyone / Not me / Me, then each other person by count (when there are
  // several). counts: Map of sender -> number of items, excluding the signed-in user.
  function fromOptions(app, counts) {
    const people = [...counts].sort((a, b) => b[1] - a[1]);
    return [["any", "Anyone"], ["others", "Not me"], ["me", "Me"],
      ...(people.length > 1 ? people.map(([s, n]) => [s, `${app.displayName(s)} (${n.toLocaleString()})`]) : [])];
  }

  const fmtTime = (ts) => new Date(ts).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  const fmtClock = (ts) => new Date(ts).toLocaleTimeString(undefined, { timeStyle: "short" });
  const fmtDay = (ts) => new Date(ts).toLocaleDateString(undefined, { weekday: "short", year: "numeric", month: "short", day: "numeric" });

  // Appends text with http(s) links as anchors and [start,end) ranges highlighted.
  function appendRich(parent, text, ranges = [], offset = 0) {
    // Links as the rest of the extension sees them (URLs and Reddit's "r/name" autolinks).
    const pieces = [];
    let last = 0;
    for (const l of BRC.findLinks(text)) {
      if (l.s > last) pieces.push({ s: last, e: l.s });
      pieces.push({ s: l.s, e: l.e, href: l.url });
      last = l.e;
    }
    if (last < text.length) pieces.push({ s: last, e: text.length });
    for (const p of pieces) {
      const host = p.href ? el("a", { href: p.href, target: "_blank", rel: "noopener noreferrer" }) : parent;
      let i = p.s;
      for (const [rs0, re0] of ranges) {
        const rs = rs0 - offset, re = re0 - offset;
        if (re <= i || rs >= p.e) continue;
        const a = Math.max(rs, i), b = Math.min(re, p.e);
        if (a > i) host.append(document.createTextNode(text.slice(i, a)));
        host.append(el("mark", { text: text.slice(a, b) }));
        i = b;
      }
      if (i < p.e) host.append(document.createTextNode(text.slice(i, p.e)));
      if (p.href) parent.append(host);
    }
  }

  // mxc://server/id -> unauthenticated media URLs (they redirect to Reddit's CDN).
  function mediaUrl(mxc, { width, height } = {}) {
    const m = /^mxc:\/\/([^/]+)\/([^/?#]+)$/.exec(mxc || "");
    if (!m) return "";
    const base = `${BRC.HOMESERVER}/_matrix/media/v3`;
    const id = `${encodeURIComponent(m[1])}/${encodeURIComponent(m[2])}`;
    if (!width) return `${base}/download/${id}`;
    return `${base}/thumbnail/${id}?width=${Math.round(width)}&height=${Math.round(height || width)}&method=scale`;
  }

  // Variable-height virtual list: items are grouped into fixed-count blocks;
  // off-screen blocks are emptied and replaced by their measured height.
  // renderItem must return exactly one node per item.
  class BlockList {
    constructor(scroller, renderItem, { blockSize = 50, estimate = 64 } = {}) {
      this.scroller = scroller;
      this.renderItem = renderItem;
      this.blockSize = blockSize;
      this.estimate = estimate;
      this.items = [];
      this.blocks = [];
      this.observer = new IntersectionObserver((entries) => this.onIntersect(entries), { root: scroller, rootMargin: "1500px 0px" });
      // Pinning: after a jump, keep the target where it landed while heights around it settle
      // (blocks render for the first time, rows switch to Reddit's element). ResizeObserver runs
      // after layout and before paint, so corrections never show. Any user input releases it.
      this.pin = null;
      this.lastProgrammaticScroll = 0;
      this.resizes = new ResizeObserver(() => this.applyPin());
      const release = () => { this.pin = null; this.cancelGlide(); };
      for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) scroller.addEventListener(type, release, { passive: true });
    }

    // target: () => element to hold steady (looked up each time, since rows can be re-rendered).
    pinTo(target, offset, ms = 2500) {
      this.pin = { target, offset, until: performance.now() + ms };
    }

    pinBottom(ms = 2500) {
      this.pin = { bottom: true, until: performance.now() + ms };
    }

    get reduceMotion() {
      return !!(globalThis.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    }

    // Eased scroll toward a target that is re-read each frame (heights keep settling while it runs).
    glide(getTarget, done, ms = 280) {
      this.cancelGlide();
      this.pin = null;
      const start = this.scroller.scrollTop, t0 = performance.now();
      const step = (now) => {
        const target = getTarget();
        if (target === null) { this.glideRaf = 0; return done(); }
        const t = Math.min(1, (now - t0) / ms);
        this.setScrollTop(start + (target - start) * (1 - Math.pow(1 - t, 3)));
        if (t < 1) this.glideRaf = requestAnimationFrame(step);
        else { this.glideRaf = 0; done(); }
      };
      this.glideRaf = requestAnimationFrame(step);
    }

    cancelGlide() {
      if (this.glideRaf) cancelAnimationFrame(this.glideRaf);
      this.glideRaf = 0;
    }

    // A long jump can't be animated (the rows in between aren't drawn), so soften it instead.
    softLanding() {
      if (this.reduceMotion || !this.scroller.animate) return;
      this.scroller.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
    }

    setScrollTop(v) {
      this.lastProgrammaticScroll = performance.now();
      this.scroller.scrollTop = v;
    }

    // Was the latest scroll event caused by us (pinning) rather than the user?
    get scrollWasProgrammatic() {
      return performance.now() - this.lastProgrammaticScroll < 60;
    }

    applyPin() {
      const p = this.pin;
      if (!p) return;
      if (performance.now() > p.until) { this.pin = null; return; }
      if (p.bottom) {
        const max = this.scroller.scrollHeight - this.scroller.clientHeight;
        if (Math.abs(this.scroller.scrollTop - max) > 0.5) this.setScrollTop(max);
        return;
      }
      const node = p.target();
      if (!node || !node.isConnected) return;
      const delta = node.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top - p.offset;
      if (Math.abs(delta) > 0.5) this.setScrollTop(this.scroller.scrollTop + delta);
    }

    setItems(items) {
      this.observer.disconnect();
      this.resizes.disconnect();
      this.items = items;
      this.scroller.replaceChildren();
      if (this.tail) this.scroller.append(this.tail);
      this.blocks = [];
      this.addBlocksFrom(0);
    }

    // An element that always stays after the last block (e.g. pending messages).
    setTail(node) {
      this.tail = node;
      this.scroller.append(node);
    }

    // Swaps in a new item list (e.g. older history merged in) without moving what's on
    // screen: the item under the viewport top keeps its exact offset.
    replaceItems(items, keyOf) {
      const atBottom = this.atBottom;
      let anchor = null;
      if (!atBottom) {
        const top = this.scroller.getBoundingClientRect().top;
        for (const blk of this.blocks) {
          if (!blk.rendered) continue;
          for (const child of blk.node.children) {
            const r = child.getBoundingClientRect();
            if (r.bottom > top) { anchor = { i: Number(child.dataset.i ?? (child.querySelector("[data-i]") || {}).dataset?.i), offset: r.top - top }; break; }
          }
          if (anchor) break;
        }
      }
      const anchorKey = anchor && Number.isFinite(anchor.i) && this.items[anchor.i] ? keyOf(this.items[anchor.i]) : null;
      this.setItems(items);
      if (atBottom || anchorKey === null) return this.scrollToEnd();
      const ni = items.findIndex((x) => keyOf(x) === anchorKey);
      if (ni < 0) return this.scrollToEnd();
      const node = this.nodeAt(ni);
      if (!node) return;
      const fix = () => { this.scroller.scrollTop += node.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top - anchor.offset; };
      fix();
      requestAnimationFrame(fix);
    }

    addBlocksFrom(b0) {
      for (let b = b0; b * this.blockSize < this.items.length; b++) {
        const count = Math.min(this.blockSize, this.items.length - b * this.blockSize);
        const node = document.createElement("div");
        node.className = "blk";
        node.style.height = `${count * this.estimate}px`;
        node._b = b;
        this.blocks.push({ node, rendered: false });
        if (this.tail) this.scroller.insertBefore(node, this.tail);
        else this.scroller.append(node);
        this.observer.observe(node);
        this.resizes.observe(node);
      }
    }

    // Appends items at the end without re-rendering the list.
    append(newItems) {
      if (!newItems.length) return;
      const start = this.items.length;
      this.items.push(...newItems);
      let b = this.blocks.length - 1;
      const last = this.blocks[b];
      if (last) {
        const lastEnd = Math.min((b + 1) * this.blockSize, this.items.length);
        if (last.rendered) {
          for (let i = Math.max(start, b * this.blockSize); i < lastEnd; i++) last.node.append(this.renderItem(this.items[i], i, this.items));
        } else {
          last.node.style.height = `${(lastEnd - b * this.blockSize) * this.estimate}px`;
        }
      }
      this.addBlocksFrom(this.blocks.length);
    }

    // Re-renders one item if its block is on screen.
    update(i) {
      const b = Math.floor(i / this.blockSize);
      const blk = this.blocks[b];
      if (!blk || !blk.rendered) return;
      const old = blk.node.children[i - b * this.blockSize];
      if (old) old.replaceWith(this.renderItem(this.items[i], i, this.items));
    }

    renderBlock(b) {
      const blk = this.blocks[b];
      if (!blk || blk.rendered) return;
      const start = b * this.blockSize;
      const end = Math.min(start + this.blockSize, this.items.length);
      const frag = document.createDocumentFragment();
      for (let i = start; i < end; i++) frag.append(this.renderItem(this.items[i], i, this.items));
      blk.node.replaceChildren(frag);
      blk.node.style.height = "";
      blk.rendered = true;
    }

    onIntersect(entries) {
      for (const e of entries) {
        const blk = this.blocks[e.target._b];
        if (!blk) continue;
        if (e.isIntersecting) this.renderBlock(e.target._b);
        else if (blk.rendered) {
          blk.node.style.height = `${blk.node.offsetHeight}px`;
          blk.node.replaceChildren();
          blk.rendered = false;
        }
      }
    }

    get atBottom() {
      const s = this.scroller;
      return s.scrollHeight - s.scrollTop - s.clientHeight < 48;
    }

    scrollToEnd({ smooth = false } = {}) {
      if (!this.blocks.length) return;
      this.renderBlock(this.blocks.length - 1);
      if (this.blocks.length > 1) this.renderBlock(this.blocks.length - 2);
      const s = this.scroller;
      const max = () => s.scrollHeight - s.clientHeight;
      if (smooth && !this.reduceMotion && max() - s.scrollTop < s.clientHeight * 1.5) {
        this.glide(max, () => { this.setScrollTop(max()); this.pinBottom(); });
        return;
      }
      this.cancelGlide();
      this.setScrollTop(s.scrollHeight);
      this.pinBottom();
    }

    nodeAt(i) {
      const b = Math.floor(i / this.blockSize);
      this.renderBlock(b);
      const node = this.blocks[b] && this.blocks[b].node.children[i - b * this.blockSize];
      return node ? (node.classList.contains("msg") ? node : node.querySelector(".msg") || node) : null;
    }

    // Renders the item's block, centers the item once, then pins it while the view settles.
    scrollToIndex(i, { flash = true } = {}) {
      // Render the neighbouring blocks first so the heights around the target are real before
      // we position (otherwise they render a frame later and the target shifts).
      const tb = Math.floor(i / this.blockSize);
      this.renderBlock(tb - 1);
      this.renderBlock(tb + 1);
      const target = this.nodeAt(i);
      if (!target) return;
      this.cancelGlide();
      const box = this.scroller.getBoundingClientRect();
      const offset = Math.max(0, (box.height - Math.min(target.getBoundingClientRect().height, box.height)) / 2);
      const b = Math.floor(i / this.blockSize), k = i - b * this.blockSize;
      const find = () => {
        const blk = this.blocks[b];
        const n = blk && blk.rendered && blk.node.children[k];
        return n && (n.classList.contains("msg") ? n : n.querySelector(".msg") || n);
      };
      const goal = () => {
        const n = find();
        return n && this.scroller.scrollTop + n.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top - offset;
      };
      const settle = () => this.pinTo(find, offset);
      const dist = Math.abs(goal() - this.scroller.scrollTop);
      if (dist < 1) settle();
      else if (!this.reduceMotion && dist < box.height * 2.5) this.glide(() => goal() ?? null, settle);
      else {
        this.setScrollTop(goal());
        settle();
        this.softLanding();
      }
      if (flash) {
        target.classList.add("flash");
        setTimeout(() => target.classList.remove("flash"), 1600);
      }
    }
  }

  BRC.ui = { CSS, el, fromOptions, fmtTime, fmtClock, fmtDay, appendRich, mediaUrl, BlockList };
})(globalThis.BRC || (globalThis.BRC = {}));
