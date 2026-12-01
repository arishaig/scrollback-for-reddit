// Links & media view for one room: filter by kind (photos, videos, GIFs, stickers, files,
// Reddit links, other links) and by sender; visual kinds show as a thumbnail grid. Picking calls opts.onPick(record).
(function (BRC) {
  "use strict";

  const { el, fmtTime, mediaUrl, BlockList } = BRC.ui;

  const KINDS = [
    ["photo", "Photos"], ["video", "Videos"], ["gif", "GIFs"], ["sticker", "Stickers"], ["file", "Files"], ["reddit", "Reddit links"], ["link", "Other links"],
  ];
  const VISUAL = new Set(["photo", "video", "gif", "sticker"]);
  const GRID_COLS = 3;
  const kindOf = (a) => (a.kind === "audio" ? "file" : a.kind === "link" && a.reddit ? "reddit" : a.kind);

  class MediaView {
    /** @param opts { onPick(record) } */
    constructor(app, opts = {}) {
      this.app = app;
      this.opts = opts;
      this.kinds = new Set(); // empty = all kinds
      this.from = "any";      // "any" | "others" | "me" | userId
      this.items = [];
      this.entries = [];

      this.chips = el("div", { class: "chips", role: "group", "aria-label": "Kinds" });
      this.fromSelect = el("select", { "aria-label": "From", onchange: () => { this.from = this.fromSelect.value; this.render(); } });
      this.status = el("div", { class: "status", role: "status" });
      this.scroller = el("div", { class: "scroll", role: "list" });
      this.list = new BlockList(this.scroller, (row) => this.renderRow(row), { blockSize: 30, estimate: 68 });
      this.root = el("div", { style: { display: "flex", flexDirection: "column", flex: "1", minHeight: "0" } },
        el("div", { class: "controls" }, this.chips,
          el("div", { class: "row" }, el("label", { class: "hint", text: "From" }), this.fromSelect, this.status)),
        this.scroller);
    }

    // items: main-timeline records of one room, oldest first.
    load(items) {
      this.items = items.filter((m) => !m.deleted && !this.app.isBlocked(m.sender));
      this.entries = BRC.attachments(this.items);
      this.renderFromOptions();
      this.render();
    }

    renderFromOptions() {
      const self = this.app.selfUserId();
      const counts = new Map();
      for (const a of this.entries) { const s = this.items[a.index].sender; counts.set(s, (counts.get(s) || 0) + 1); }
      counts.delete(self);
      const options = BRC.ui.fromOptions(this.app, counts);
      if (!options.some(([v]) => v === this.from)) this.from = "any";
      this.fromSelect.replaceChildren(...options.map(([v, label]) => el("option", { value: v, text: label, selected: v === this.from })));
    }

    matchesFrom(a) {
      const sender = this.items[a.index].sender, self = this.app.selfUserId();
      if (this.from === "any") return true;
      if (this.from === "others") return sender !== self;
      if (this.from === "me") return sender === self;
      return sender === this.from;
    }

    renderChips(byKind) {
      this.chips.replaceChildren(...KINDS.filter(([k]) => byKind.get(k)).map(([k, label]) =>
        el("button", { class: "chip-toggle", "aria-pressed": String(this.kinds.has(k)), text: `${label} ${byKind.get(k)}`, onclick: () => {
          this.kinds.has(k) ? this.kinds.delete(k) : this.kinds.add(k);
          this.render();
        } })));
      if (this.kinds.size) this.chips.append(el("button", { class: "chip-clear", text: "Clear", onclick: () => { this.kinds.clear(); this.render(); } }));
    }

    render() {
      const fromOk = this.entries.filter((a) => this.matchesFrom(a));
      const byKind = new Map();
      for (const a of fromOk) byKind.set(kindOf(a), (byKind.get(kindOf(a)) || 0) + 1);
      for (const k of [...this.kinds]) if (!byKind.get(k)) this.kinds.delete(k);
      this.renderChips(byKind);
      const shown = this.kinds.size ? fromOk.filter((a) => this.kinds.has(kindOf(a))) : fromOk;
      this.grid = shown.length > 0 && shown.every((a) => VISUAL.has(kindOf(a)));
      this.status.textContent = `${shown.length.toLocaleString()} item${shown.length === 1 ? "" : "s"}`;
      const rows = [];
      if (this.grid) for (let i = 0; i < shown.length; i += GRID_COLS) rows.push({ grid: shown.slice(i, i + GRID_COLS) });
      else for (const a of shown) rows.push({ entry: a });
      this.list.estimate = this.grid ? 140 : 68;
      this.list.setItems(rows);
      if (!rows.length) this.scroller.append(el("div", { class: "empty", text: this.entries.length ? "Nothing matches these filters." : "Nothing here yet. Older items appear as history downloads." }));
      this.scroller.scrollTop = 0;
    }

    renderRow(row) {
      if (row.grid) return el("div", { class: "media-grid" }, ...row.grid.map((a) => this.renderTile(a)));
      return this.renderEntry(row.entry);
    }

    thumbOf(m, size) {
      const md = m.media;
      if (!md) return "";
      const src = md.nsfw && md.blurMxc ? md.blurMxc : md.thumbMxc || ((md.sticker || /^image\//.test(md.mimetype || "") || m.msgtype === "m.image") ? md.mxc : null);
      return src ? mediaUrl(src, { width: size, height: size }) : "";
    }

    renderTile(a) {
      const m = this.items[a.index];
      const pick = () => this.opts.onPick && this.opts.onPick(m);
      const src = this.thumbOf(m, 280);
      const label = `${a.kind === "gif" ? "GIF" : a.kind} from ${this.app.displayName(m.sender)}, ${fmtTime(m.ts)}`;
      return el("button", { class: "tile", title: label, "aria-label": label, onclick: pick },
        src ? el("img", { loading: "lazy", decoding: "async", alt: "", src }) : el("span", { class: "tile-kind", text: a.kind }),
        a.kind === "video" ? el("span", { class: "tile-badge" }, BRC.ui.icon("play-fill")) : a.kind === "gif" ? el("span", { class: "tile-badge" }, BRC.ui.icon("gif")) : null);
    }

    renderEntry(a) {
      const m = this.items[a.index];
      const title = el("div", { class: "title" });
      let lead;
      if (a.kind === "link") {
        lead = el("div", { class: "kind link", text: "link" });
        title.append(el("span", { class: "host", text: a.subreddit ? `r/${a.subreddit}` : a.host }), " ",
          el("a", { href: a.url, target: "_blank", rel: "noopener noreferrer", text: a.url.replace(/^https?:\/\/(www\.)?/, ""), onclick: (e) => e.stopPropagation() }));
      } else {
        const src = this.thumbOf(m, 104);
        lead = src ? el("img", { class: "thumb", loading: "lazy", alt: "", src }) : el("div", { class: "kind", text: a.kind });
        title.textContent = a.label && a.label !== "Image" ? a.label : a.kind === "gif" ? "GIF" : a.kind;
      }
      const pick = () => this.opts.onPick && this.opts.onPick(m);
      const pic = this.app.avatar(m.sender);
      return el("div", { class: "att", role: "listitem", tabindex: "0", title: "Show in timeline", onclick: pick, onkeydown: (e) => { if (e.key === "Enter") pick(); } },
        lead,
        el("div", { class: "main" }, title,
          el("div", { class: "meta" }, pic ? el("img", { class: "mini-avatar", src: pic, alt: "", loading: "lazy" }) : "",
            el("span", { class: "who", text: this.app.displayName(m.sender) }), el("span", { text: fmtTime(m.ts) }))));
    }
  }

  BRC.MediaView = MediaView;
})(globalThis.BRC || (globalThis.BRC = {}));
