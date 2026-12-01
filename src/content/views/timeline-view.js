// Timeline view: virtualized main timeline with date pill, calendar, live
// updates, inline media, reactions, thread summaries and message actions.
(function (BRC) {
  "use strict";

  const { el, fmtClock, fmtDay, appendRich, mediaUrl, BlockList } = BRC.ui;
  const MAX_MEDIA = 320;
  const FIVE_MIN = 5 * 60 * 1000;

  class TimelineView {
    /**
     * @param app   see src/content/main.js
     * @param opts  { actions: boolean, toast(text) }
     */
    constructor(app, opts = {}) {
      this.app = app;
      this.opts = opts;
      this.roomId = null;
      this.items = [];
      this.byId = new Map();
      this.days = BRC.dayIndex([]);
      this.unseen = 0;

      this.scroller = el("div", { class: "scroll" });
      this.list = new BlockList(this.scroller, (m, i, all) => this.renderItem(m, i, all), { estimate: 56 });
      this.datePill = el("button", { class: "date-pill", title: "Jump to date", onclick: () => this.openCalendar() });
      this.newPill = el("button", { class: "new-pill", hidden: true, title: "Jump to latest (End)", onclick: () => this.scrollToLatest() });
      this.calendar = el("div", { class: "calendar", hidden: true, role: "dialog", "aria-label": "Jump to date" });
      this.calendar.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.closeCalendar(); } });
      this.picker = null;
      this.nativeQueue = new Set(); // light rows waiting to be upgraded to Reddit's own element
      this.rawCache = new Map();    // eventId -> raw event JSON string
      this.nativeDone = new Set();  // eventIds that have shown Reddit's element
      this.lastScroll = 0;
      this.pending = []; // local echoes: { id, body, ts, el, timer }
      this.pendingZone = el("div", { class: "pending-zone" });
      this.list.setTail(this.pendingZone);
      this.root = el("div", { class: "reader-wrap" }, this.datePill, this.calendar, this.scroller, this.newPill);

      let pillTimer, ticking = false;
      this.scroller.addEventListener("scroll", () => {
        // Our own pinning corrections aren't user scrolling: don't hold back native upgrades for them.
        if (!this.list.scrollWasProgrammatic) this.lastScroll = performance.now();
        if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; this.onScroll(); }); }
        clearTimeout(pillTimer);
        pillTimer = setTimeout(() => { if (!this.datePill.matches(":hover")) this.datePill.classList.remove("show"); }, 1500);
      }, { passive: true });
    }

    // ---- data ---------------------------------------------------------------

    // System events (joins, renames…) follow Reddit's visibility rules for the chat type.
    visible(rec) {
      return rec.kind !== "system" || BRC.systemVisible(rec, this.chatType);
    }

    setItems(roomId, items, { focusEventId, chatType } = {}) {
      this.roomId = roomId;
      this.chatType = chatType;
      this.items = items.filter((m) => this.visible(m)).sort(BRC.compareTimeline);
      this.reindex();
      this.closeCalendar();
      this.closePicker();
      this.datePill.classList.remove("show");
      this.unseen = 0;
      this.newPill.hidden = true;
      this.clearPending();
      this.list.setItems(this.items);
      if (!this.items.length) this.scroller.append(el("div", { class: "empty", text: "No messages stored for this chat yet." }));
      if (!(focusEventId && this.scrollToEvent(focusEventId))) this.list.scrollToEnd();
    }

    // Older history merged in (e.g. after a background download): keep the reader's place.
    mergeItems(items) {
      const sorted = items.filter((m) => this.visible(m)).sort(BRC.compareTimeline);
      if (sorted.length === this.items.length && sorted.every((m, i) => m.eventId === this.items[i].eventId)) return;
      this.items = sorted;
      this.reindex();
      this.list.replaceItems(this.items, (m) => m.eventId);
    }

    // ---- local echo -----------------------------------------------------------

    // Shows a message the user just sent with Reddit's composer until the real one arrives.
    addPending(body) {
      const id = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const state = el("span", { class: "state", text: "Sending…" });
      const bodyEl = el("div", { class: "body" });
      appendRich(bodyEl, body);
      const node = el("div", { class: "msg pending" },
        el("div", { class: "meta" }, el("span", { class: "who", text: this.app.displayName(this.app.selfUserId()) }), state),
        bodyEl);
      const p = { id, body, ts: Date.now(), el: node, state };
      // Not confirmed in 20 s: say so (Reddit's own view shows the real status).
      p.timer = setTimeout(() => { node.classList.add("failed"); state.textContent = "Not confirmed yet · check Reddit view (Alt+Shift+R)"; }, 20000);
      this.pending.push(p);
      this.pendingZone.append(node);
      this.list.scrollToEnd();
      return id;
    }

    // Drops the echo matching a real message from the user.
    confirmPending(rec) {
      if (!this.pending.length || rec.sender !== this.app.selfUserId()) return;
      const i = this.pending.findIndex((p) => p.body.trim() === (rec.body || "").trim());
      if (i < 0) return;
      const [p] = this.pending.splice(i, 1);
      clearTimeout(p.timer);
      p.el.remove();
    }

    clearPending() {
      for (const p of this.pending) { clearTimeout(p.timer); p.el.remove(); }
      this.pending = [];
    }

    reindex() {
      this.byId = new Map(this.items.map((m, i) => [m.eventId, i]));
      this.days = BRC.dayIndex(this.items);
    }

    // Applies live changes: new messages, in-place updates (reactions, threads), deletions.
    apply({ changed = [], removed = [] }) {
      for (const rec of changed) this.rawCache.delete(rec.eventId);
      const wasAtBottom = this.list.atBottom;
      const appended = [], refresh = [];
      let needsReset = false;
      for (const rec of changed) {
        if (rec.roomId !== this.roomId || rec.mainSeq === undefined || !this.visible(rec)) continue;
        this.confirmPending(rec);
        const i = this.byId.get(rec.eventId);
        if (i !== undefined) {
          if (JSON.stringify(this.items[i]) === JSON.stringify(rec)) continue;
          this.items[i] = rec;
          refresh.push(i);
        } else if (!this.items.length || BRC.compareTimeline(rec, this.items[this.items.length - 1]) > 0) {
          appended.push(rec);
        } else {
          needsReset = true; // an older gap filled in; rare
          this.items.push(rec);
        }
      }
      this.refreshRows(refresh);
      for (const id of removed) {
        const i = this.byId.get(id);
        if (i === undefined) continue;
        this.items[i] = { ...this.items[i], deleted: true };
        this.list.update(i);
      }
      if (needsReset) {
        const anchor = this.items[this.topVisibleIndex()];
        this.items.sort(BRC.compareTimeline);
        this.reindex();
        this.list.setItems(this.items);
        if (wasAtBottom || !anchor) this.list.scrollToEnd();
        else this.list.scrollToIndex(this.byId.get(anchor.eventId), { flash: false });
        return;
      }
      if (!appended.length) return;
      appended.sort(BRC.compareTimeline);
      const empty = !this.items.length;
      const start = this.items.length;
      for (const rec of appended) this.byId.set(rec.eventId, this.items.length + appended.indexOf(rec));
      if (empty) { const e = this.scroller.querySelector(":scope > .empty"); if (e) e.remove(); }
      this.list.append(appended);
      this.items = this.list.items;
      this.days = BRC.extendDayIndex(this.days, this.items, start);
      const mineOnly = appended.every((r) => r.sender === this.app.selfUserId());
      if (wasAtBottom || mineOnly) this.list.scrollToEnd({ smooth: true });
      else {
        this.unseen += appended.length;
        this.updateJumpPill();
      }
    }

    // Redraws changed rows. Rows showing Reddit's element wait for its fresh raw event first, so
    // the old row stays up until the new one can be upgraded in the same frame (no light flash).
    refreshRows(indices) {
      const wait = indices.filter((i) => this.nativeDone.has(this.items[i].eventId));
      for (const i of indices) if (!wait.includes(i)) this.list.update(i);
      if (!wait.length || !this.app.nativeReady()) { for (const i of wait) this.list.update(i); return; }
      const ids = wait.map((i) => this.items[i].eventId);
      const redraw = () => {
        for (const id of ids) { const j = this.byId.get(id); if (j !== undefined) this.list.update(j); }
      };
      this.app.rawEvents(ids).then((got) => {
        for (const id of ids) this.rawCache.set(id, got.has(id) ? JSON.stringify(got.get(id)) : "");
        redraw();
      }, redraw);
    }

    patchLocal(eventId, fn) {
      const i = this.byId.get(eventId);
      if (i === undefined) return;
      this.items[i] = fn({ ...this.items[i] });
      this.list.update(i);
    }

    // ---- navigation ---------------------------------------------------------

    scrollToEvent(eventId) {
      const i = this.byId.get(eventId);
      if (i === undefined) return false;
      this.list.scrollToIndex(i);
      return true;
    }

    scrollToLatest() {
      this.unseen = 0;
      this.newPill.hidden = true;
      this.list.scrollToEnd();
    }

    onScroll() {
      this.updateDatePill();
      this.updateJumpPill();
    }

    // "Jump to latest" whenever the view isn't at the newest message; counts arrivals meanwhile.
    updateJumpPill() {
      if (this.list.atBottom) {
        this.unseen = 0;
        this.newPill.hidden = true;
        return;
      }
      this.newPill.replaceChildren(el("span", { text: this.unseen ? `${this.unseen} new message${this.unseen === 1 ? "" : "s"}` : "Jump to latest" }), BRC.ui.icon("caret-down"));
      this.newPill.classList.toggle("has-new", this.unseen > 0);
      this.newPill.hidden = !this.items.length;
    }

    topVisibleIndex() {
      const box = this.scroller.getBoundingClientRect();
      const root = this.root.getRootNode();
      for (const dy of [12, 40, 80]) {
        const hit = root.elementFromPoint && root.elementFromPoint(box.left + box.width / 2, box.top + dy);
        const msg = hit && (hit.closest(".msg") || (hit.parentElement && hit.parentElement.querySelector(".msg")));
        if (msg && msg.dataset.i !== undefined) return Number(msg.dataset.i);
      }
      return -1;
    }

    updateDatePill() {
      const m = this.items[this.topVisibleIndex()];
      if (!m) return;
      this.datePill.textContent = fmtDay(m.ts);
      this.datePill.classList.add("show");
    }

    openCalendar() {
      if (!this.items.length) return;
      const i = this.topVisibleIndex();
      const ts = (this.items[i] || this.items[this.items.length - 1]).ts;
      const d = new Date(ts);
      this.calMonth = { y: d.getFullYear(), m: d.getMonth() };
      this.calCurrent = BRC.dayKey(ts);
      this.renderCalendar();
      this.calendar.hidden = false;
      const first = this.calendar.querySelector('[aria-current="date"]') || this.calendar.querySelector(".cal-grid button:not([disabled])");
      if (first) first.focus();
    }

    closeCalendar() { this.calendar.hidden = true; }

    // Scrolls to the first message at or after `ts`.
    scrollToTime(ts) {
      if (!this.items.length) return;
      this.list.scrollToIndex(Math.min(BRC.firstIndexAtOrAfter(this.items, ts), this.items.length - 1));
    }

    renderCalendar() {
      const { y, m } = this.calMonth;
      const months = [...this.days.months.keys()].sort((a, b) => a - b);
      const cur = y * 100 + m + 1;
      const idx = months.indexOf(cur);
      const go = (k) => { if (k === undefined) return; this.calMonth = { y: Math.floor(k / 100), m: (k % 100) - 1 }; this.renderCalendar(); };
      const select = el("select", { "aria-label": "Month", onchange: () => go(Number(select.value)) });
      for (const k of [...months].reverse()) {
        const label = new Date(Math.floor(k / 100), (k % 100) - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
        select.append(el("option", { value: String(k), selected: k === cur, text: `${label} (${this.days.months.get(k).toLocaleString()})` }));
      }
      const grid = el("div", { class: "cal-grid" });
      for (const w of ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]) grid.append(el("div", { class: "dow", text: w }));
      const maxCount = Math.max(1, ...this.days.counts.values());
      for (const week of BRC.monthGrid(y, m)) {
        for (const day of week) {
          if (day === null) { grid.append(el("div")); continue; }
          const key = y * 10000 + (m + 1) * 100 + day;
          const count = this.days.counts.get(key) || 0;
          const b = el("button", {
            disabled: !count, text: String(day),
            "aria-label": `${new Date(y, m, day).toLocaleDateString(undefined, { dateStyle: "long" })}: ${count} message${count === 1 ? "" : "s"}`,
            "aria-current": key === this.calCurrent ? "date" : false,
            title: count ? `${count} message${count === 1 ? "" : "s"}` : "",
            onclick: () => { this.closeCalendar(); this.list.scrollToIndex(this.days.first.get(key)); },
          });
          if (count) b.append(el("span", { class: "dot", style: { opacity: String(0.35 + 0.65 * Math.min(1, count / maxCount)) } }));
          grid.append(b);
        }
      }
      const prevK = idx > 0 ? months[idx - 1] : idx < 0 ? [...months].reverse().find((k) => k < cur) : undefined;
      const nextK = idx >= 0 ? months[idx + 1] : months.find((k) => k > cur);
      this.calendar.replaceChildren(
        el("div", { class: "cal-head" },
          el("button", { class: "icon-btn", "aria-label": "Previous month with messages", disabled: prevK === undefined, onclick: () => go(prevK) }, BRC.ui.icon("caret-left")),
          select,
          el("button", { class: "icon-btn", "aria-label": "Next month with messages", disabled: nextK === undefined, onclick: () => go(nextK) }, BRC.ui.icon("caret-right"))),
        grid,
        el("div", { class: "cal-foot" },
          el("button", { class: "secondary", text: "Oldest", onclick: () => { this.closeCalendar(); this.list.scrollToIndex(0); } }),
          el("button", { class: "secondary", text: "Latest", onclick: () => { this.closeCalendar(); this.scrollToLatest(); } }),
          el("span", { style: { flex: "1" } }),
          el("button", { class: "secondary", text: "Close", onclick: () => this.closeCalendar() })));
    }

    // ---- rendering ----------------------------------------------------------

    renderItem(m, i, all) {
      if (m.deleted || this.app.isBlocked(m.sender)) {
        const gone = el("div", { class: "msg gone" });
        gone.dataset.i = i;
        return gone;
      }
      let p = i - 1;
      while (p >= 0 && (all[p].deleted || this.app.isBlocked(all[p].sender))) p--;
      const prev = all[p];
      const newDay = !prev || BRC.dayKey(prev.ts) !== BRC.dayKey(m.ts);
      if (m.kind === "system") {
        const line = el("div", { class: "msg sys", text: this.systemText(m) });
        line.dataset.i = i;
        return newDay ? el("div", {}, el("div", { class: "day", text: fmtDay(m.ts) }), line) : line;
      }
      const cont = !newDay && prev.kind !== "system" && prev.sender === m.sender && m.ts - prev.ts < FIVE_MIN;
      const msg = el("div", { class: cont ? "msg cont" : "msg" },
        cont ? null : this.renderAvatar(m.sender),
        el("div", { class: "meta" }, el("span", { class: "who", text: this.app.displayName(m.sender) }), el("span", { text: fmtClock(m.ts) })));
      msg.dataset.i = i;
      // Queued even before the bridge is ready (pumpNative waits for it), so rows drawn on a
      // fresh page load still upgrade.
      msg.dataset.eid = m.eventId;
      msg.dataset.cont = cont ? "1" : "0";
      // Thread replies stay light rows: Reddit's element is only known to work for main-timeline events.
      // A row that was already upgraded (re-drawn after an update or after scrolling back) gets its
      // slot straight away: the bridge fills it before the next paint, so it never flashes light.
      if (!m.threadRoot) {
        const raw = this.nativeDone.has(m.eventId) && this.rawCache.get(m.eventId);
        if (raw && this.app.nativeReady()) this.attachNative(msg, raw);
        else { this.nativeQueue.add(msg); this.kickNative(); }
      }
      if (m.collapsed && !m.revealed && m.sender !== this.app.selfUserId()) {
        msg.append(el("button", { class: "collapsed", text: "Message hidden: it may contain offensive content · Show",
          onclick: () => this.patchLocal(m.eventId, (x) => ({ ...x, revealed: true })) }));
        if (!newDay) return msg;
        return el("div", {}, el("div", { class: "day", text: fmtDay(m.ts) }), msg);
      }
      if (m.media) msg.append(this.renderMedia(m));
      else {
        const body = el("div", { class: "body" });
        appendRich(body, m.body);
        msg.append(body);
      }
      if (m.reactions && m.reactions.length) msg.append(this.renderReactions(m));
      if (m.threadRoot) {
        msg.append(el("button", { class: "thread-btn in-thread", text: "↳ Reply in thread", onclick: () => this.app.openThread(m.roomId, m.threadRoot) }));
      }
      if (m.thread) {
        msg.append(el("button", { class: "thread-btn", onclick: () => this.app.openThread(m.roomId, m.eventId),
          text: `${m.thread.count} repl${m.thread.count === 1 ? "y" : "ies"}${m.thread.latestTs ? ` · last ${fmtClock(m.thread.latestTs)}` : ""}` }));
      }
      if (this.opts.actions) msg.append(this.renderActions(m));
      if (!newDay) return msg;
      return el("div", {}, el("div", { class: "day", text: fmtDay(m.ts) }), msg);
    }

    systemText(m) {
      const actor = this.app.displayName(m.sender);
      const target = m.stateKey ? (m.displayname || this.app.displayName(m.stateKey)) : actor;
      switch (m.type) {
        case "m.room.name": return m.name ? `${actor} renamed the chat to “${m.name}”` : `${actor} removed the chat name`;
        case "com.reddit.persistent_messaging_settings":
          return m.persistent ? `${actor} turned on Persistent Messaging. Sent messages can't be deleted until it's turned off.` : `${actor} turned off Persistent Messaging.`;
        default:
          if (m.membership === "join") return `${target} joined the chat`;
          if (m.membership === "invite") return `${actor} invited ${target}`;
          if (m.membership === "ban") return `${actor} banned ${target}`;
          if (m.membership === "leave") return `${target} left the chat`;
          return `${target} updated their membership`;
      }
    }

    renderAvatar(userId) {
      const url = this.app.avatar(userId);
      if (url) return el("img", { class: "avatar", src: url, alt: "", loading: "lazy", decoding: "async" });
      const name = this.app.displayName(userId) || "?";
      return el("span", { class: "avatar letter", text: name.replace(/^u\//, "").charAt(0).toUpperCase() });
    }

    // ---- native upgrade --------------------------------------------------------
    // Rows near the viewport get a <brc-native> slot that the page-world bridge fills with
    // Reddit's own <rs-timeline-event> (~1.6 ms each), a few per frame, nearest first, and
    // only once scrolling settles, so flinging stays smooth. Light rows remain the fallback.

    kickNative(delay = 0) {
      if (this.nativeTimer || this.nativeRaf) return;
      const go = () => { this.nativeTimer = null; this.nativeRaf = requestAnimationFrame(() => { this.nativeRaf = null; this.pumpNative(); }); };
      if (delay) this.nativeTimer = setTimeout(go, delay); else go();
    }

    async pumpNative() {
      for (const n of this.nativeQueue) if (!n.isConnected) this.nativeQueue.delete(n);
      if (!this.nativeQueue.size) return;
      // On a fresh page load the first render usually beats the page-world bridge (it checks
      // every 500 ms), so keep waiting for it instead of leaving the rows light until a scroll.
      if (!this.app.nativeReady()) return this.kickNative(1000);
      const sinceScroll = performance.now() - this.lastScroll;
      if (sinceScroll < 120) return this.kickNative(130 - sinceScroll);
      const box = this.scroller.getBoundingClientRect();
      const near = [];
      for (const n of this.nativeQueue) {
        const r = n.getBoundingClientRect();
        const d = r.bottom < box.top ? box.top - r.bottom : r.top > box.bottom ? r.top - box.bottom : 0;
        if (d <= 600) near.push({ n, d });
      }
      if (!near.length) return;
      near.sort((a, b) => a.d - b.d);
      const missing = near.slice(0, 40).map((x) => x.n.dataset.eid).filter((id) => !this.rawCache.has(id));
      if (missing.length) {
        const got = await this.app.rawEvents(missing);
        for (const id of missing) this.rawCache.set(id, got.has(id) ? JSON.stringify(got.get(id)) : "");
        if (this.rawCache.size > 3000) for (const k of [...this.rawCache.keys()].slice(0, 1000)) this.rawCache.delete(k);
        return this.kickNative();
      }
      const t0 = performance.now();
      let done = 0;
      for (const { n } of near) {
        if (done >= 4 || performance.now() - t0 > 6) break;
        this.nativeQueue.delete(n);
        const raw = this.rawCache.get(n.dataset.eid);
        if (!raw || !n.isConnected) continue; // no raw event: stays a light row
        this.attachNative(n, raw);
        done++;
      }
      if (this.nativeQueue.size) this.kickNative();
    }

    attachNative(n, raw) {
      const slot = document.createElement("brc-native");
      slot.dataset.raw = raw;
      slot.dataset.compact = n.dataset.cont;
      n.append(slot);
      this.nativeDone.add(n.dataset.eid);
    }

    renderMedia(m) {
      const md = m.media;
      const isImage = md.sticker || /^image\//.test(md.mimetype || "") || m.msgtype === "m.image";
      if (!isImage) {
        const a = el("a", { class: "file-link", href: mediaUrl(md.mxc), target: "_blank", rel: "noopener noreferrer" },
          BRC.ui.icon(m.msgtype === "m.video" ? "play-fill" : "external"), el("span", { text: m.body || "file" }));
        return el("div", { class: "body" }, a);
      }
      const max = md.sticker ? 128 : MAX_MEDIA;
      let w = md.w || max, h = md.h || max;
      const scale = Math.min(1, max / w, max / h);
      w = Math.max(32, Math.round(w * scale));
      h = Math.max(32, Math.round(h * scale));
      const veiled = md.nsfw && md.blurMxc;
      const img = el("img", { loading: "lazy", decoding: "async", alt: m.body || "image",
        src: mediaUrl(veiled ? md.blurMxc : md.mxc, { width: w * 2, height: h * 2 }) });
      const box = el("button", { class: md.sticker ? "media sticker" : "media", style: { width: `${w}px`, height: `${h}px` },
        "aria-label": veiled ? "NSFW image, click to show" : "Open image" }, img);
      if (veiled) box.append(el("span", { class: "veil", text: "NSFW · click to show" }));
      box.addEventListener("click", () => {
        if (veiled && box.querySelector(".veil")) {
          box.querySelector(".veil").remove();
          img.src = mediaUrl(md.mxc, { width: w * 2, height: h * 2 });
          return;
        }
        this.openLightbox(mediaUrl(md.mxc), m.body);
      });
      return box;
    }

    renderReactions(m) {
      const row = el("div", { class: "reactions" });
      for (const r of m.reactions) {
        const info = BRC.snoomoji.get(r.key);
        const chip = el("button", { class: r.mine ? "chip mine" : "chip", title: info ? info.name : r.key,
          "aria-pressed": String(!!r.mine), onclick: () => this.toggleReaction(m, r.key) },
          el("img", { src: BRC.snoomoji.url(r.key), alt: info ? info.name : "reaction", loading: "lazy" }),
          el("span", { text: String(r.count) }));
        if (!this.opts.actions) chip.disabled = true;
        row.append(chip);
      }
      return row;
    }

    renderActions(m) {
      const bar = el("div", { class: "actions-bar" });
      for (const r of BRC.snoomoji.QUICK) {
        bar.append(el("button", { title: r.name, "aria-label": `React ${r.name}`, onclick: () => this.toggleReaction(m, r.key) },
          el("img", { src: BRC.snoomoji.url(r.key), alt: "", loading: "lazy" })));
      }
      const { icon } = BRC.ui;
      bar.append(el("button", { title: "Add reaction", "aria-label": "Add reaction", onclick: (e) => this.openPicker(m, e.currentTarget) }, icon("sentiment-good")));
      bar.append(el("button", { title: "Reply in thread", "aria-label": "Reply in thread", onclick: () => this.app.openThread(m.roomId, m.eventId) }, icon("reply")));
      bar.append(el("button", { title: "Copy link", "aria-label": "Copy link", onclick: () => this.app.copyLink(m.roomId, m.eventId) }, icon("link")));
      if (m.sender === this.app.selfUserId()) {
        bar.append(el("button", { title: "Delete message", "aria-label": "Delete message", onclick: () => this.deleteMessage(m) }, icon("delete")));
      }
      return bar;
    }

    openPicker(m, anchor) {
      this.closePicker();
      const picker = el("div", { class: "picker", role: "dialog", "aria-label": "Reactions" });
      for (const r of [...BRC.snoomoji.QUICK, ...BRC.snoomoji.ALL]) {
        picker.append(el("button", { title: r.name, "aria-label": r.name, onclick: () => { this.closePicker(); this.toggleReaction(m, r.key); } },
          el("img", { src: BRC.snoomoji.url(r.key), alt: "", loading: "lazy" })));
      }
      picker.style.right = "12px";
      picker.style.visibility = "hidden";
      this.root.append(picker);
      // Below the anchor if it fits inside the list, else above it; clamped to the list either way.
      const wrap = this.root.getBoundingClientRect();
      const a = anchor.getBoundingClientRect();
      const h = Math.min(picker.offsetHeight, wrap.height - 16);
      const below = a.bottom - wrap.top + 4, above = a.top - wrap.top - 4 - h;
      const top = below + h <= wrap.height - 8 ? below : above >= 8 ? above : wrap.height - 8 - h;
      Object.assign(picker.style, { top: `${Math.max(8, top)}px`, maxHeight: `${h}px`, visibility: "" });
      this.picker = picker;
      picker.addEventListener("keydown", (e) => { if (e.key === "Escape") this.closePicker(); });
      setTimeout(() => {
        this.pickerAway = (e) => { if (!e.composedPath().includes(picker)) this.closePicker(); };
        this.root.getRootNode().addEventListener("pointerdown", this.pickerAway, true);
      });
      const first = picker.querySelector("button");
      if (first) first.focus();
    }

    closePicker() {
      if (this.picker) this.picker.remove();
      this.picker = null;
      this.nativeQueue = new Set(); // light rows waiting to be upgraded to Reddit's own element
      this.rawCache = new Map();    // eventId -> raw event JSON string
      this.lastScroll = 0;
      this.pending = []; // local echoes: { id, body, ts, el, timer }
      this.pendingZone = el("div", { class: "pending-zone" });
      this.list.setTail(this.pendingZone);
      if (this.pickerAway) this.root.getRootNode().removeEventListener("pointerdown", this.pickerAway, true);
      this.pickerAway = null;
    }

    // Optimistic toggle; the live tail reconciles with the server's aggregate.
    async toggleReaction(m, key) {
      const cur = (m.reactions || []).find((r) => r.key === key);
      const mine = cur && cur.mine;
      const before = m.reactions;
      this.patchLocal(m.eventId, (x) => {
        const list = (x.reactions || []).map((r) => ({ ...r }));
        const r = list.find((y) => y.key === key);
        if (mine) { r.count--; delete r.mine; }
        else if (r) { r.count++; r.mine = "pending"; }
        else list.push({ key, count: 1, mine: "pending" });
        x.reactions = list.filter((y) => y.count > 0);
        return x;
      });
      try {
        if (mine && mine !== "pending") await this.app.actions.unreact(m.roomId, mine);
        else if (!mine) await this.app.actions.react(m.roomId, m.eventId, key);
      } catch (e) {
        this.patchLocal(m.eventId, (x) => ({ ...x, reactions: before }));
        this.toast(`Reaction failed: ${e.message}`);
      }
    }

    async deleteMessage(m) {
      if (!confirm("Delete this message for everyone?")) return;
      this.patchLocal(m.eventId, (x) => ({ ...x, deleted: true }));
      try {
        await this.app.actions.deleteMessage(m.roomId, m.eventId);
      } catch (e) {
        this.patchLocal(m.eventId, (x) => ({ ...x, deleted: false }));
        this.toast(`Couldn't delete: ${e.message}`);
      }
    }

    openLightbox(src, alt) {
      const box = el("div", { class: "lightbox", role: "dialog", "aria-label": "Image", tabindex: "-1" }, el("img", { src, alt: alt || "image" }));
      const close = () => box.remove();
      box.addEventListener("click", close);
      box.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
      this.root.append(box);
      box.focus();
    }

    toast(text) {
      if (this.opts.toast) this.opts.toast(text);
    }
  }

  BRC.TimelineView = TimelineView;
})(globalThis.BRC || (globalThis.BRC = {}));
