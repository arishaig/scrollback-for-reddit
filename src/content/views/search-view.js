// Search view: query box, scope toggle, results. Picking a result calls opts.onPick(doc).
(function (BRC) {
  "use strict";

  const { el, fmtTime, appendRich } = BRC.ui;

  class SearchView {
    /** @param opts { onPick(doc), allRooms?: boolean } */
    constructor(app, opts = {}) {
      this.app = app;
      this.opts = opts;
      this.allRooms = !!opts.allRooms;
      this.lastSearch = null;
      this.shown = 0;

      this.input = el("input", { type: "search", placeholder: "Search messages…", "aria-label": "Search messages", autocomplete: "off" });
      let debounce;
      this.input.addEventListener("input", () => { clearTimeout(debounce); debounce = setTimeout(() => this.run(), 150); });
      this.input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { clearTimeout(debounce); this.run(); }
        if (e.key === "ArrowDown") { const f = this.results.querySelector(".result"); if (f) { e.preventDefault(); f.focus(); } }
      });
      this.scopeHere = el("button", { "aria-pressed": String(!this.allRooms), text: "This chat", onclick: () => this.setScope(false) });
      this.scopeAll = el("button", { "aria-pressed": String(this.allRooms), text: "All chats", onclick: () => this.setScope(true) });
      this.status = el("div", { class: "status", role: "status" });
      this.results = el("div", { class: "scroll", role: "list" });
      this.results.addEventListener("keydown", (e) => {
        const cur = e.target.closest(".result");
        if (!cur) return;
        if (e.key === "ArrowDown" && cur.nextElementSibling) { e.preventDefault(); cur.nextElementSibling.focus(); }
        if (e.key === "ArrowUp") { e.preventDefault(); (cur.previousElementSibling || this.input).focus(); }
      });
      const code = (t) => el("code", { text: t });
      this.root = el("div", { class: "view", style: { display: "flex", flexDirection: "column", flex: "1", minHeight: "0" } },
        el("div", { class: "controls" },
          el("div", { class: "row" }, this.input),
          el("div", { class: "row" }, el("div", { class: "seg", role: "group", "aria-label": "Scope" }, this.scopeHere, this.scopeAll), this.status),
          el("div", { class: "hint" }, "Filters: ", code('"phrase"'), " ", code("-word"), " ", code("from:name"), " ", code("after:2024-06"), " ",
            code("before:2025"), " ", code("on:2024-06-15"), " ", code("has:link"), " ", code("has:photo"), " ", code("has:gif"), " ", code("has:video"), " ", code("has:reaction"), " ", code("reaction:joy"), " ", code("day:fri"), " ", code("hour:14"), " ", code("words:2-3"), " ", code("from:me"), " ", code("is:thread"))),
        this.results);
    }

    focus() {
      this.input.focus();
      this.input.select();
    }

    // Fill the box with a query for this chat (the caller opens the drawer, which runs it).
    setQuery(text) {
      this.input.value = text;
      this.allRooms = false;
      this.scopeAll.setAttribute("aria-pressed", "false");
      this.scopeHere.setAttribute("aria-pressed", "true");
    }

    setStatus(text, isError = false) {
      this.status.textContent = text;
      this.status.classList.toggle("error", isError);
    }

    setScope(all) {
      this.allRooms = all;
      this.scopeAll.setAttribute("aria-pressed", String(all));
      this.scopeHere.setAttribute("aria-pressed", String(!all));
      this.run();
    }

    run() {
      const text = this.input.value.trim();
      const roomId = this.app.currentRoomId();
      if (!roomId && !this.allRooms) {
        this.results.replaceChildren(el("div", { class: "empty", text: "Open a chat, or switch to “All chats”." }));
        return;
      }
      if (!text) {
        this.results.replaceChildren();
        this.setStatus(`${this.app.indexSize().toLocaleString()} messages indexed`);
        return;
      }
      const r = this.app.search(text, { currentRoomId: roomId, allRooms: this.allRooms });
      this.lastSearch = r;
      if (r.query.errors.length) this.setStatus(r.query.errors.join("; "), true);
      else this.setStatus(`${r.total.toLocaleString()} result${r.total === 1 ? "" : "s"} · ${r.ms.toFixed(0)} ms`);
      this.results.replaceChildren();
      this.results.scrollTop = 0;
      this.shown = 0;
      if (!r.results.length) {
        this.results.append(el("div", { class: "empty", text: BRC.isEmptyQuery(r.query) ? "" : "No matches in indexed messages." }));
        return;
      }
      this.showMore();
    }

    showMore() {
      const r = this.lastSearch;
      const more = this.results.querySelector(".more");
      if (more) more.remove();
      const end = Math.min(this.shown + 100, r.results.length);
      const frag = document.createDocumentFragment();
      for (let i = this.shown; i < end; i++) frag.append(this.renderResult(r.results[i], r.query));
      this.results.append(frag);
      this.shown = end;
      if (end < r.results.length) this.results.append(el("button", { class: "secondary more", text: "Show more", onclick: () => this.showMore() }));
      else if (r.total > r.results.length) this.results.append(el("div", { class: "empty", text: `Showing the newest ${r.results.length}. Refine the search to see older matches.` }));
    }

    snippet(doc, query) {
      const ranges = BRC.highlightRanges(doc.fold, query);
      const MAX = 280;
      let start = 0;
      if (doc.body.length > MAX && ranges.length) start = Math.max(0, ranges[0][0] - 80);
      const end = Math.min(doc.body.length, start + MAX);
      return { text: (start > 0 ? "…" : "") + doc.body.slice(start, end) + (end < doc.body.length ? "…" : ""), ranges, offset: start - (start > 0 ? 1 : 0) };
    }

    renderResult(doc, query) {
      const s = this.snippet(doc, query);
      const body = el("div", { class: "body" });
      appendRich(body, s.text, s.ranges, s.offset);
      const meta = el("div", { class: "meta" });
      if (this.allRooms) meta.append(el("span", { class: "room", text: this.app.roomLabel(doc.roomId) }), "·");
      const pic = this.app.avatar(doc.sender);
      meta.append(pic ? el("img", { class: "mini-avatar", src: pic, alt: "", loading: "lazy" }) : "", el("span", { class: "who", text: this.app.displayName(doc.sender) }), el("span", { text: fmtTime(doc.ts) }));
      if (doc.threadRoot) meta.append(el("span", { class: "badge", text: "thread" }));
      if (doc.msgtype !== "m.text") meta.append(el("span", { class: "badge", text: doc.msgtype.replace(/^m\./, "") }));
      const pick = () => this.opts.onPick && this.opts.onPick(doc);
      return el("div", { class: "result", role: "listitem", tabindex: "0", onclick: pick, onkeydown: (e) => { if (e.key === "Enter") pick(); } }, meta, body);
    }
  }

  BRC.SearchView = SearchView;
})(globalThis.BRC || (globalThis.BRC = {}));
