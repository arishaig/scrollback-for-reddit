// Analytics for the open chat: activity over time by kind, per person, time of day by weekday,
// and reactions, with range / granularity / kind / sender filters. Charts are plain inline SVG
// and HTML (no chart library). Colours are the dataviz reference palette, validated for these
// surfaces: the categorical order is fixed per kind, so a filter never repaints a kind.
(function (BRC) {
  "use strict";

  const { el } = BRC.ui;
  const A = BRC.analytics;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const DAY = 86400000;

  const LABELS = { message: "Messages", photo: "Photos", gif: "GIFs", video: "Videos", sticker: "Stickers", file: "Files", link: "Links" };
  const RANGES = [["all", "All time", Infinity], ["30", "30 days", 30], ["90", "90 days", 90], ["365", "1 year", 365]];
  const UNITS = [["auto", "Auto"], ["day", "Day"], ["week", "Week"], ["month", "Month"]];
  const TOP_PEOPLE = 10;

  const CSS = `
.an { display: flex; flex-direction: column; flex: 1; min-height: 0; position: relative; }
.an { --k-message: #2a78d6; --k-photo: #eb6834; --k-gif: #1baf7a; --k-video: #eda100; --k-sticker: #e87ba4; --k-file: #008300; --k-link: #6250d6;
  --seq-0: #cde2fb; --seq-1: #9ec5f4; --seq-2: #6da7ec; --seq-3: #3987e5; --seq-4: #256abf; --seq-5: #184f95; --grid: #e1e0d9; --axis: #c3c2b7; --muted: #6f6e69; }
:host([data-scheme="dark"]) .an { --k-message: #3987e5; --k-photo: #d95926; --k-gif: #199e70; --k-video: #c98500; --k-sticker: #d55181; --k-file: #008300; --k-link: #9085e9;
  --seq-0: #104281; --seq-1: #184f95; --seq-2: #256abf; --seq-3: #3987e5; --seq-4: #6da7ec; --seq-5: #b7d3f6; --grid: #2c2c2a; --axis: #383835; --muted: #898781; }
@media (prefers-color-scheme: dark) { :host(:not([data-scheme])) .an { --k-message: #3987e5; --k-photo: #d95926; --k-gif: #199e70; --k-video: #c98500; --k-sticker: #d55181; --k-file: #008300; --k-link: #9085e9;
  --seq-0: #104281; --seq-1: #184f95; --seq-2: #256abf; --seq-3: #3987e5; --seq-4: #6da7ec; --seq-5: #b7d3f6; --grid: #2c2c2a; --axis: #383835; --muted: #898781; } }
.an-filters { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; padding: 10px 16px; border-bottom: 1px solid var(--line); }
.an-filters .seg { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.an-filters select { font: inherit; font-size: 12px; color: var(--fg); background: var(--bg-2); border: 1px solid var(--line); border-radius: 8px; padding: 3px 6px; max-width: 220px; }
.an-chips { display: flex; flex-wrap: wrap; gap: 6px; width: 100%; }
.an-chips .chip-toggle { display: inline-flex; align-items: center; gap: 6px; }
.sw { display: inline-block; width: 10px; height: 10px; border-radius: 2px; flex: none; }
.an-body { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 16px 24px; }
.an-card { padding: 14px 0; border-bottom: 1px solid var(--line); }
.an-card:last-child { border-bottom: 0; }
.an-card h3 { margin: 0 0 2px; font-size: 14px; }
.an-sub { font-size: 12px; color: var(--fg-2); margin-bottom: 8px; }
.an-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--fg-2); margin: 6px 0; }
.an-legend span { display: inline-flex; align-items: center; gap: 6px; }
.an svg { display: block; overflow: visible; }
.an svg text { fill: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
.an .hit { fill: transparent; cursor: pointer; }
.an .hit:hover, .an .hit:focus { fill: color-mix(in srgb, var(--fg) 6%, transparent); outline: none; }
.an .cell:hover, .an .cell:focus { stroke: var(--fg); stroke-width: 1.5; outline: none; }
.an-rows { display: grid; grid-template-columns: minmax(80px, max-content) 1fr; gap: 6px 10px; align-items: center; font-size: 13px; }
.an-name { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--fg); }
.an-name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.an-name.pick, .an-bar.pick, .an .pick { cursor: pointer; }
.an svg .cell.pick:hover, .an svg .cell.pick:focus { stroke: var(--fg); stroke-width: 1.5; outline: none; }
.an svg text.pick:hover, .an svg text.pick:focus { text-decoration: underline; outline: none; }
.an-name.pick:focus-visible { outline: 2px solid var(--k-message); outline-offset: 2px; border-radius: 4px; }
.an-name.hot span { text-decoration: underline; }
.an-bar.hot .an-track { filter: brightness(1.25); }
.an-name img.snoo { width: 22px; height: 22px; }
.an-bar { display: flex; align-items: center; gap: 8px; min-width: 0; }
.an-track { display: flex; gap: 2px; height: 14px; min-width: 2px; }
.an-track i { display: block; height: 100%; min-width: 1px; }
.an-track i:last-child { border-radius: 0 4px 4px 0; }
.an-val { font-size: 12px; color: var(--fg-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
.an-two { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px 32px; }
.an-two h4 { margin: 0 0 8px; font-size: 12px; font-weight: 600; color: var(--fg-2); }
.an-tip { position: absolute; z-index: 2; pointer-events: none; background: var(--bg); border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--shadow);
  padding: 6px 10px; font-size: 12px; min-width: 120px; }
.an-tip .t { color: var(--fg-2); margin-bottom: 4px; }
.an-tip .r { display: flex; align-items: center; gap: 6px; }
.an-tip .r b { font-variant-numeric: tabular-nums; min-width: 2.5em; text-align: right; color: var(--fg); }
.an-tip .r i { display: inline-block; width: 10px; height: 2px; border-radius: 1px; }
.an-tip .r span { color: var(--fg-2); }
.an details { margin-top: 8px; font-size: 12px; }
.an summary { cursor: pointer; color: var(--fg-2); }
.an table { border-collapse: collapse; margin-top: 6px; font-variant-numeric: tabular-nums; }
.an th, .an td { padding: 2px 10px 2px 0; text-align: right; }
.an th:first-child, .an td:first-child { text-align: left; }
.an th { color: var(--fg-2); font-weight: 600; }
.an-link { border: 0; background: none; padding: 0; color: var(--accent); font: inherit; cursor: pointer; text-decoration: underline; }
.an-loc { display: inline-flex; gap: 6px; margin-left: 8px; align-items: center; }
.an-loc input { font: inherit; font-size: 12px; color: var(--fg); background: var(--bg-2); border: 1px solid var(--line); border-radius: 6px; padding: 2px 6px; width: 120px; }
.an .sunwin:focus { outline: 1px solid var(--fg-2); outline-offset: 2px; }
.an svg text.word { font-weight: 600; cursor: pointer; }
.an svg text.word:hover, .an svg text.word:focus { text-decoration: underline; outline: none; }
.an-check { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
.an-nav { display: flex; gap: 6px; padding: 8px 16px; border-bottom: 1px solid var(--line); overflow-x: auto; scrollbar-width: none; }
.an-nav::-webkit-scrollbar { display: none; }
.an-nav button { flex: none; font: inherit; font-size: 12px; color: var(--fg-2); background: none; border: 1px solid var(--line); border-radius: 999px; padding: 2px 10px; cursor: pointer; }
.an-nav button:hover { color: var(--fg); }
.an-nav button[aria-current="true"] { color: var(--fg); background: var(--bg-2); border-color: var(--fg-2); }
.an-scale { display: inline-flex; align-items: center; gap: 2px; font-size: 11px; color: var(--fg-2); }
.an-scale i { display: inline-block; width: 14px; height: 10px; border-radius: 2px; }
`;

  const svg = (tag, attrs = {}, ...children) => {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
    for (const c of children) if (c != null) n.append(c);
    return n;
  };
  const compact = (n) => n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n);
  const kindColor = (k) => `var(--k-${k})`;

  // Clean y ticks: 0 .. a round max with about 4 steps.
  function ticks(max) {
    if (max <= 0) return [0, 1];
    const raw = max / 4, pow = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw);
    const out = [];
    for (let v = 0; v <= max + step * 0.999; v += step) out.push(Math.round(v * 100) / 100);
    return out;
  }

  // A column whose top corners are rounded (the data end), square at the baseline.
  function topRounded(x, y, w, h, r) {
    r = Math.min(r, w / 2, h);
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }

  function bucketLabel(t, unit, long) {
    const d = new Date(t);
    if (unit === "month") return d.toLocaleDateString(undefined, long ? { month: "long", year: "numeric" } : { month: "short", year: "2-digit" });
    const s = d.toLocaleDateString(undefined, long ? { month: "short", day: "numeric", year: "numeric" } : { month: "short", day: "numeric" });
    return unit === "week" && long ? `Week of ${s}` : s;
  }

  const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]; // heatmap rows, Monday first

  class AnalyticsView {
    /** @param opts { onPickTime(ts) } */
    constructor(app, opts = {}) {
      this.app = app;
      this.opts = opts;
      this.rows = [];
      this.range = "all";
      this.unit = "auto";
      this.count = "messages"; // "turns": Activity and Per person count turns (runs of one sender) instead
      this.from = "any";
      this.kinds = new Set();
      this.common = false; // word cloud: keep common words

      const seg = (options, get, set) => {
        const wrap = el("div", { class: "seg", role: "group" });
        const render = () => wrap.replaceChildren(...options.map(([v, label]) =>
          el("button", { "aria-pressed": String(get() === v), text: label, onclick: () => { set(v); render(); this.render(); } })));
        render();
        return wrap;
      };
      this.fromSelect = el("select", { "aria-label": "From", onchange: () => { this.from = this.fromSelect.value; this.render(); } });
      this.chips = el("div", { class: "an-chips", role: "group", "aria-label": "Kinds" });
      const filters = el("div", { class: "an-filters" },
        seg(RANGES, () => this.range, (v) => { this.range = v; }),
        seg(UNITS, () => this.unit, (v) => { this.unit = v; }),
        seg([["messages", "Messages"], ["turns", "Turns"]], () => this.count, (v) => { this.count = v; }),
        el("label", { class: "hint", text: "From" }), this.fromSelect,
        this.chips);
      this.nav = el("nav", { class: "an-nav", "aria-label": "Sections", hidden: true });
      this.body = el("div", { class: "an-body" });
      this.body.addEventListener("scroll", () => this.markSection(), { passive: true });
      this.tip = el("div", { class: "an-tip", hidden: true, role: "status" });
      this.root = el("div", { class: "an" }, el("style", { text: CSS }), filters, this.nav, this.body, this.tip);
      this.width = 0;
      new ResizeObserver(() => {
        const w = Math.floor(this.body.clientWidth - 32);
        if (w > 0 && Math.abs(w - this.width) > 8) { this.width = w; this.render(); }
      }).observe(this.body);
    }

    // items: the open chat's main-timeline records, oldest first.
    load(items) {
      this.cache = this.cache || new WeakMap();
      this.rows = A.prepare(items, { isBlocked: (s) => this.app.isBlocked(s), cache: this.cache });
      this.renderFromOptions();
      this.render();
    }

    renderFromOptions() {
      const self = this.app.selfUserId();
      const counts = new Map();
      for (const r of this.rows) if (r.sender !== self) counts.set(r.sender, (counts.get(r.sender) || 0) + 1);
      const options = BRC.ui.fromOptions(this.app, counts);
      if (!options.some(([v]) => v === this.from)) this.from = "any";
      this.fromSelect.replaceChildren(...options.map(([v, label]) => el("option", { value: v, text: label, selected: v === this.from })));
    }

    filter(withKinds = true) {
      const days = RANGES.find(([v]) => v === this.range)[2];
      return { from: this.from, self: this.app.selfUserId(), kinds: withKinds ? this.kinds : new Set(), start: days === Infinity ? -Infinity : Date.now() - days * DAY };
    }

    render() {
      if (!this.width) return;
      this.hideTip();
      // Chip counts ignore the kinds filter, so they show what each chip would add.
      const unfiltered = A.select(this.rows, this.filter(false));
      const totals = Object.fromEntries(A.KINDS.map((k) => [k, 0]));
      for (const r of unfiltered) { totals[r.kind]++; totals.link += r.links; }
      this.renderChips(totals);
      const rows = A.select(this.rows, this.filter());
      if (!rows.length) {
        this.body.replaceChildren(el("div", { class: "empty", text: this.rows.length ? "No messages match these filters." : "No messages yet. History downloads older ones." }));
        this.nav.hidden = true;
        return;
      }
      const shown = this.kinds.size ? A.KINDS.filter((k) => this.kinds.has(k)) : A.KINDS.filter((k) => totals[k] > 0);
      const links = !this.kinds.size || this.kinds.has("link");
      const counted = this.count === "turns" ? A.turnRows(rows) : rows;
      this.body.replaceChildren(this.activity(counted, shown), this.people(counted, shown), links ? this.subreddits(rows) : null, !this.kinds.size || this.kinds.has("message") ? this.wordCloud(rows) : null, this.conversations(), !this.kinds.size || this.kinds.has("message") ? this.lengthAndEmoji(rows) : null, this.heatmap(counted, rows), this.reactions(rows));
      this.renderNav();
    }

    // A pill per card (short names), scrolling the card to the top; the one in view is marked.
    renderNav() {
      const SHORT = { "Activity over time": "Activity", "Per person": "People", "Message length & emoji": "Length & emoji", "When people write": "When" };
      const cards = [...this.body.querySelectorAll(".an-card")];
      this.nav.replaceChildren(...cards.map((card) => {
        const title = card.querySelector("h3").textContent;
        return el("button", { type: "button", text: SHORT[title] || title, "data-title": title, onclick: () => {
          const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
          this.body.scrollTo({ top: card.offsetTop - this.body.offsetTop, behavior: calm ? "auto" : "smooth" });
        } });
      }));
      this.nav.hidden = cards.length < 2;
      this.markSection();
    }

    markSection() {
      const cards = [...this.body.querySelectorAll(".an-card")];
      if (!cards.length) return;
      const top = this.body.scrollTop + 8;
      let cur = cards[0];
      for (const c of cards) if (c.offsetTop - this.body.offsetTop <= top) cur = c;
      if (this.body.scrollTop + this.body.clientHeight >= this.body.scrollHeight - 2) cur = cards[cards.length - 1];
      const title = cur.querySelector("h3").textContent;
      for (const b of this.nav.children) b.setAttribute("aria-current", String(b.dataset.title === title));
    }

    renderChips(totals) {
      this.chips.replaceChildren(...A.KINDS.filter((k) => totals[k] || this.kinds.has(k)).map((k) =>
        el("button", { class: "chip-toggle", "aria-pressed": String(this.kinds.has(k)), onclick: () => {
          this.kinds.has(k) ? this.kinds.delete(k) : this.kinds.add(k);
          this.render();
        } }, el("span", { class: "sw", style: { background: kindColor(k) } }), `${LABELS[k]} ${totals[k].toLocaleString()}`)));
      if (this.kinds.size) this.chips.append(el("button", { class: "chip-clear", text: "Clear", onclick: () => { this.kinds.clear(); this.render(); } }));
    }

    legend(kinds) {
      return el("div", { class: "an-legend" }, ...kinds.map((k) => el("span", {}, el("span", { class: "sw", style: { background: kindColor(k) } }), LABELS[k])));
    }

    // ---- tooltip ----------------------------------------------------------------

    showTip(title, lines, target) {
      this.tip.replaceChildren(el("div", { class: "t", text: title }), ...lines.map((line) => {
        if (typeof line === "string") return el("div", { class: "r" }, el("span", { text: line }));
        const [value, label, color] = line;
        return el("div", { class: "r" }, color ? el("i", { style: { background: color } }) : null, el("b", { text: value.toLocaleString() }), el("span", { text: label }));
      }));
      this.tip.hidden = false;
      const box = this.root.getBoundingClientRect(), r = target.getBoundingClientRect();
      const w = this.tip.offsetWidth, h = this.tip.offsetHeight;
      let left = r.left + r.width / 2 - box.left - w / 2;
      left = Math.max(8, Math.min(left, box.width - w - 8));
      let top = r.top - box.top - h - 8;
      if (top < 8) top = r.bottom - box.top + 8;
      Object.assign(this.tip.style, { left: `${left}px`, top: `${top}px` });
    }
    hideTip() { this.tip.hidden = true; }
    hover(node, show) {
      node.addEventListener("pointerenter", () => show(node));
      node.addEventListener("focus", () => show(node));
      node.addEventListener("pointerleave", () => this.hideTip());
      node.addEventListener("blur", () => this.hideTip());
    }

    // ---- charts -----------------------------------------------------------------

    activity(rows, kinds) {
      let lo = Infinity, hi = -Infinity;
      for (const r of rows) { if (r.ts < lo) lo = r.ts; if (r.ts > hi) hi = r.ts; }
      const unit = this.unit === "auto" ? A.autoUnit(hi - lo) : this.unit;
      const buckets = A.bucketize(rows, unit, this.kinds);
      const W = this.width, H = 200, padL = 40, padB = 22, padT = 8;
      const plotW = W - padL, plotH = H - padB - padT;
      const max = Math.max(...buckets.map((b) => b.total));
      const ys = ticks(max), top = ys[ys.length - 1];
      const y = (v) => padT + plotH - (v / top) * plotH;
      const band = plotW / buckets.length;
      const barW = Math.max(1, Math.min(24, band * 0.7));
      const gap = band >= 6 ? 2 : 0;
      const g = svg("svg", { width: W, height: H, role: "img", "aria-label": `Activity per ${unit}` });
      for (const v of ys) {
        g.append(svg("line", { x1: padL, x2: W, y1: y(v), y2: y(v), stroke: v === 0 ? "var(--axis)" : "var(--grid)", "stroke-width": 1, "shape-rendering": "crispEdges" }));
        g.append(svg("text", { x: padL - 6, y: y(v) + 4, "text-anchor": "end" }, compact(v)));
      }
      // X labels: about one per 90px, at bucket starts.
      const every = Math.max(1, Math.ceil(buckets.length / Math.max(1, Math.floor(plotW / 90))));
      buckets.forEach((b, i) => {
        const cx = padL + band * i + band / 2;
        if (i % every === 0) g.append(svg("text", { x: cx, y: H - 6, "text-anchor": "middle" }, bucketLabel(b.t, unit, false)));
        let base = y(0);
        const order = kinds.filter((k) => b.counts[k] > 0);
        order.forEach((k, j) => {
          const h = (b.counts[k] / top) * plotH;
          const last = j === order.length - 1;
          const hh = Math.max(0.5, h - (last ? 0 : gap));
          g.append(last ? svg("path", { d: topRounded(cx - barW / 2, base - h, barW, h, 4), fill: kindColor(k) })
            : svg("rect", { x: cx - barW / 2, y: base - hh, width: barW, height: hh, fill: kindColor(k) }));
          base -= h;
        });
        const hit = svg("rect", { class: "hit", x: padL + band * i, y: padT, width: band, height: plotH, tabindex: "0", role: "button",
          "aria-label": `${bucketLabel(b.t, unit, true)}: ${b.total} items. Show in timeline` });
        this.hover(hit, (n) => this.showTip(bucketLabel(b.t, unit, true), [[b.total, "total"], ...kinds.filter((k) => b.counts[k]).map((k) => [b.counts[k], LABELS[k], kindColor(k)])], n));
        const pick = () => { if (this.opts.onPickTime) this.opts.onPickTime(b.t); };
        hit.addEventListener("click", pick);
        hit.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
        g.append(hit);
      });
      const table = el("table", {}, el("tr", {}, el("th", { text: unit[0].toUpperCase() + unit.slice(1) }), ...kinds.map((k) => el("th", { text: LABELS[k] })), el("th", { text: "Total" })),
        ...buckets.filter((b) => b.total).reverse().map((b) => el("tr", {}, el("td", { text: bucketLabel(b.t, unit, false) }),
          ...kinds.map((k) => el("td", { text: b.counts[k].toLocaleString() })), el("td", { text: b.total.toLocaleString() }))));
      const sum = buckets.reduce((n, b) => n + b.total, 0);
      return el("section", { class: "an-card" }, el("h3", { text: "Activity over time" }),
        el("div", { class: "an-sub", text: `${sum.toLocaleString()} ${this.count === "turns" ? (sum === 1 ? "turn" : "turns") : (sum === 1 ? "item" : "items")} in total · one bar per ${unit} · click a bar to jump to that ${unit}` }),
        kinds.length > 1 ? this.legend(kinds) : null, g, el("details", {}, el("summary", { text: "Show as table" }), table));
    }

    people(rows, kinds) {
      const all = A.perSender(rows, this.kinds);
      const top = all.slice(0, TOP_PEOPLE);
      if (all.length > TOP_PEOPLE) {
        const rest = { sender: null, total: 0, counts: Object.fromEntries(A.KINDS.map((k) => [k, 0])) };
        for (const s of all.slice(TOP_PEOPLE)) { rest.total += s.total; for (const k of A.KINDS) rest.counts[k] += s.counts[k]; }
        top.push(rest);
      }
      const max = Math.max(...top.map((s) => s.total));
      const grid = el("div", { class: "an-rows" });
      for (const s of top) {
        const name = s.sender ? this.app.displayName(s.sender) : `${all.length - TOP_PEOPLE} others`;
        const pic = s.sender && this.app.avatar(s.sender);
        const track = el("div", { class: "an-track", style: { width: `${Math.max(0.5, (s.total / max) * 100)}%` } });
        for (const k of kinds) {
          if (!s.counts[k]) continue;
          const seg = el("i", { style: { flex: `${s.counts[k]} 1 0`, background: kindColor(k) }, tabindex: "0", "aria-label": `${name}: ${s.counts[k]} ${LABELS[k]}` });
          this.hover(seg, (n) => this.showTip(name, [[s.counts[k], LABELS[k], kindColor(k)], [s.total, "total"]], n));
          // A segment searches that person's messages of that kind (text has no filter, so it is all of theirs).
          if (s.sender) this.svgPick(seg, [this.fromQuery(s.sender), k !== "message" && `has:${k}`].filter(Boolean).join(" "), `Search ${name}: ${LABELS[k]}`);
          track.append(seg);
        }
        const label = el("div", { class: "an-name" }, pic ? el("img", { class: "mini-avatar", src: pic, alt: "", loading: "lazy" }) : null, el("span", { text: name }));
        const bar = el("div", { class: "an-bar" }, track, el("span", { class: "an-val", text: s.total.toLocaleString() }));
        this.wirePick(label, bar, this.fromQuery(s.sender));
        grid.append(label, bar);
      }
      return el("section", { class: "an-card" }, el("h3", { text: "Per person" }),
        el("div", { class: "an-sub", text: all.length > TOP_PEOPLE ? `Top ${TOP_PEOPLE} of ${all.length} people` : `${all.length} ${all.length === 1 ? "person" : "people"}` }),
        kinds.length > 1 ? this.legend(kinds) : null, grid);
    }

    // ---- daylight ---------------------------------------------------------------

    // The device position when "precise location" is on (localStorage "brc:precise" + "brc:precise-loc" = "lat,lon",
    // set from Settings), else a manual override ("brc:location" = "lat,lon"), else the time zone's city.
    location() {
      let saved = null;
      try {
        if (localStorage.getItem("brc:precise") === "on") {
          const p = BRC.sun.parseLatLon(localStorage.getItem("brc:precise-loc"));
          if (p) return { ...p, precise: true };
        }
      } catch { /* storage blocked */ }
      try { saved = BRC.sun.parseLatLon(localStorage.getItem("brc:location")); } catch { /* storage blocked */ }
      if (saved) return { ...saved, manual: true };
      return BRC.sun.locationFromTimeZone();
    }

    saveLocation(text) {
      try { if (text == null) localStorage.removeItem("brc:location"); else localStorage.setItem("brc:location", text); } catch { /* storage blocked */ }
      this.daylightCache = null;
      this.render();
    }

    daylight(rows, loc) {
      if (loc.lat == null || !rows.length) return null;
      let lo = Infinity, hi = -Infinity;
      for (const r of rows) { if (r.ts < lo) lo = r.ts; if (r.ts > hi) hi = r.ts; }
      const key = [Math.floor(lo / DAY), Math.floor(hi / DAY), loc.lat, loc.lon].join();
      if (!this.daylightCache || this.daylightCache.key !== key) this.daylightCache = { key, lo, hi, w: BRC.sun.daylightWindow(lo, hi, loc.lat, loc.lon) };
      return this.daylightCache;
    }

    locationLine(loc) {
      const form = el("form", { class: "an-loc", hidden: true, onsubmit: (e) => {
        e.preventDefault();
        const v = BRC.sun.parseLatLon(input.value);
        if (!v) { input.setCustomValidity("Enter latitude, longitude, e.g. 40.7, -74.0"); input.reportValidity(); return; }
        this.saveLocation(`${v.lat},${v.lon}`);
      } });
      const input = el("input", { type: "text", "aria-label": "Latitude, longitude", placeholder: "40.7, -74.0", value: loc.manual ? `${loc.lat}, ${loc.lon}` : "",
        oninput: () => input.setCustomValidity("") });
      form.append(input, el("button", { class: "secondary", type: "submit", text: "Save" }),
        loc.manual ? el("button", { class: "secondary", type: "button", text: "Use time zone", onclick: () => this.saveLocation(null) }) : null);
      if (loc.precise) return el("div", { class: "an-sub" }, `Daylight at your precise location ${loc.lat.toFixed(2)}, ${loc.lon.toFixed(2)} · change in Settings`);
      const where = loc.manual ? `${loc.lat.toFixed(2)}, ${loc.lon.toFixed(2)}` : loc.lat != null ? `estimated from ${loc.zone.replace(/_/g, " ")}` : null;
      const toggle = el("button", { class: "an-link", type: "button", text: where ? "change" : "set your location", onclick: () => { form.hidden = !form.hidden; if (!form.hidden) input.focus(); } });
      return el("div", { class: "an-sub" }, where ? `Daylight ${where} · ` : "Daylight needs a location · ", toggle, form);
    }

    // Settings › "Merge stretched words" (localStorage "brc:merge-stretched").
    mergeStretched() {
      try { return localStorage.getItem("brc:merge-stretched") === "on"; } catch { return false; }
    }

    stretchForms() {
      try { return A.parseForms(localStorage.getItem("brc:stretch-forms")); } catch { return [...A.DEFAULT_FORMS]; }
    }

    heatmap(counted, rows) {
      const noun = this.count === "turns" ? "turn" : "message";
      const m = A.hourByWeekday(counted);
      const max = Math.max(1, ...m.flat());
      const loc = this.location();
      const day = this.daylight(rows, loc);
      const strip = day ? 26 : 0;
      const padL = 40, padT = 4 + strip, padB = 18;
      const cell = Math.max(8, Math.min(28, Math.floor((this.width - padL) / 24)));
      const W = padL + cell * 24, H = padT + cell * 7 + padB;
      const g = svg("svg", { width: W, height: H, role: "img", "aria-label": `${noun}s by hour and weekday` });
      const monday = new Date(2024, 0, 1); // a Monday
      const dayName = (i) => new Date(monday.getTime() + i * DAY).toLocaleDateString(undefined, { weekday: "short" });
      const hourName = (h) => new Date(2024, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric" });
      if (day) this.daylightStrip(g, day, loc, { x: (h) => padL + h * cell, top: 4, gridTop: padT, cell });
      for (let d = 0; d < 7; d++) {
        const dayLabel = svg("text", { x: padL - 6, y: padT + cell * d + cell / 2 + 4, "text-anchor": "end" }, dayName(d));
        this.svgPick(dayLabel, `day:${DAY_KEYS[d]}`, `Search messages sent on ${dayName(d)}`);
        g.append(dayLabel);
        for (let h = 0; h < 24; h++) {
          const v = m[d][h];
          const step = v ? Math.min(5, Math.floor((v / max) * 6)) : -1;
          const rect = svg("rect", { class: "cell", x: padL + h * cell + 1, y: padT + d * cell + 1, width: cell - 2, height: cell - 2, rx: 2,
            fill: step < 0 ? "var(--bg-2)" : `var(--seq-${step})`, tabindex: "0", "aria-label": `${dayName(d)} ${hourName(h)}: ${v} ${noun}s` });
          this.hover(rect, (n) => this.showTip(`${dayName(d)}, ${hourName(h)}`, [[v, v === 1 ? noun : `${noun}s`]], n));
          if (v) this.svgPick(rect, `day:${DAY_KEYS[d]} hour:${h}`);
          g.append(rect);
        }
      }
      for (let h = 0; h < 24; h += 3) {
        const hourLabel = svg("text", { x: padL + h * cell + cell / 2, y: H - 4, "text-anchor": "middle" }, hourName(h));
        this.svgPick(hourLabel, `hour:${h}`, `Search messages sent at ${hourName(h)}`);
        g.append(hourLabel);
      }
      const scale = el("span", { class: "an-scale" }, "Fewer", ...[0, 1, 2, 3, 4, 5].map((i) => el("i", { style: { background: `var(--seq-${i})` } })), "More");
      return el("section", { class: "an-card" }, el("h3", { text: "When people write" }),
        el("div", { class: "an-sub" }, `${noun === "turn" ? "Turns" : "Messages"} by weekday and hour, in your time zone · `, scale), this.locationLine(loc), g);
    }

    // Sunrise and sunset windows (earliest to latest over the dates shown) above the grid.
    daylightStrip(g, { lo, hi, w }, loc, { x, top, gridTop }) {
      const clock = (h) => { const hh = ((h % 24) + 24) % 24; return new Date(2024, 0, 1, Math.floor(hh), Math.round((hh % 1) * 60)).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); };
      const dateOf = (t, opts) => new Date(t).toLocaleDateString(undefined, opts);
      const month = { month: "short", year: "numeric" }, dayOpts = { month: "short", day: "numeric", year: "numeric" };
      const span = dateOf(lo, dayOpts) === dateOf(hi, dayOpts) ? dateOf(lo, dayOpts)
        : dateOf(lo, month) === dateOf(hi, month) ? `${dateOf(lo, { month: "short", day: "numeric" })} – ${dateOf(hi, dayOpts)}`
        : `${dateOf(lo, month)} – ${dateOf(hi, month)}`;
      const source = loc.manual || loc.precise ? `at ${loc.lat.toFixed(2)}, ${loc.lon.toFixed(2)}` : `estimated from ${loc.zone.replace(/_/g, " ")} (±30 min)`;
      const barY = top + 12, barH = 6;
      const polar = [w.polarDay && `midnight sun on ${w.polarDay} of ${w.sampled} sampled days`, w.polarNight && `no sunrise on ${w.polarNight} of ${w.sampled} sampled days`].filter(Boolean);
      if (!w.rise) {
        g.append(svg("text", { x: x(0), y: barY + barH }, polar.join(" · ") || "No daylight data"));
        return;
      }
      const windowMark = (range, glyph, name) => {
        const [a, b] = range;
        // Under 5 minutes apart (e.g. a single day): one time, not a range.
        const when = b - a < 5 / 60 ? clock(a) : `${clock(a)} – ${clock(b)}`;
        // Split a window that crosses midnight into its two pieces.
        const pieces = b > 24 ? [[a, 24], [0, b - 24]] : [[a, b]]; // windows start within [0, 24)
        const grp = svg("g", { class: "sunwin", tabindex: "0", role: "img",
          "aria-label": `${name} ${when}, ${span}, ${source}` });
        for (const [p, q] of pieces) {
          const x0 = x(p), x1 = Math.max(x(q), x0 + 3);
          grp.append(svg("rect", { x: x0, y: barY, width: x1 - x0, height: barH, rx: 3, fill: "var(--fg-2)", opacity: "0.55" }),
            svg("line", { x1: x0, x2: x0, y1: barY + barH, y2: gridTop, stroke: "var(--axis)", "stroke-width": 1 }),
            svg("line", { x1: x1, x2: x1, y1: barY + barH, y2: gridTop, stroke: "var(--axis)", "stroke-width": 1 }));
        }
        const mid = x(((pieces[0][0] + pieces[0][1]) / 2));
        grp.append(svg("text", { x: mid, y: top + 8, "text-anchor": "middle" }, `${glyph}\uFE0E ${name}`));
        // Larger invisible hit area than the 6 px bar.
        const hx = x(pieces[0][0]) - 4, hw = Math.max(x(pieces[0][1]) - x(pieces[0][0]), 3) + 8;
        grp.append(svg("rect", { x: hx, y: top - 2, width: hw, height: gridTop - top, fill: "transparent" }));
        this.hover(grp, (n) => this.showTip(`${name} ${when}`, [span, source, ...polar], n));
        g.append(grp);
      };
      windowMark(w.rise, "☀", "Sunrise");
      windowMark(w.set, "☾", "Sunset");
    }

    // Single-series horizontal bars: label cell, bar, value at the tip.
    // `pick(item)` returns a search query; clicking the row (label or bar) opens the search for it.
    barList(items, label, color, limit, fmt = (n) => n.toLocaleString(), pick = null) {
      const max = Math.max(...items.slice(0, limit).map((it) => it.count), 1);
      const grid = el("div", { class: "an-rows" });
      for (const it of items.slice(0, limit)) {
        const name = label(it);
        const bar = el("div", { class: "an-bar" },
          el("div", { class: "an-track", style: { width: `${Math.max(0.5, (it.count / max) * 100)}%` } }, el("i", { style: { flex: "1", background: color } })),
          el("span", { class: "an-val", text: fmt(it.count) }));
        this.wirePick(name, bar, pick && pick(it));
        grid.append(name, bar);
      }
      return grid;
    }

    // Make a label cell and its bar cell one click target that opens Search with `query` (ignored when empty).
    wirePick(name, bar, query) {
      if (!query || !this.opts.onSearch) return;
      const hot = (on) => { name.classList.toggle("hot", on); bar.classList.toggle("hot", on); };
      const go = () => this.opts.onSearch(query);
      name.setAttribute("role", "button");
      name.setAttribute("tabindex", "0");
      name.setAttribute("aria-label", `Search messages: ${name.textContent.trim() || query}`);
      name.title = `Search ${query}`;
      name.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
      for (const n of [name, bar]) {
        n.classList.add("pick");
        n.addEventListener("click", go);
        n.addEventListener("mouseenter", () => hot(true));
        n.addEventListener("mouseleave", () => hot(false));
      }
      name.addEventListener("focus", () => hot(true));
      name.addEventListener("blur", () => hot(false));
    }

    // Search query for one person's messages.
    fromQuery(sender) {
      if (!sender) return null;
      return sender === this.app.selfUserId() ? "from:me" : `from:${AnalyticsView.quoted(this.app.displayName(sender))}`;
    }

    // Wire an SVG element (or any node) as a search button.
    svgPick(node, query, label) {
      if (!query || !this.opts.onSearch) return;
      const go = (e) => { e.stopPropagation(); this.opts.onSearch(query); };
      node.setAttribute("role", "button");
      node.setAttribute("tabindex", "0");
      if (label) node.setAttribute("aria-label", label);
      node.classList.add("pick");
      node.addEventListener("click", go);
      node.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(e); } });
    }

    // Quote a value for the search box; quotes inside it can't be escaped, so drop them.
    static quoted(text) { return `"${String(text).replace(/"/g, "")}"`; }

    subreddits(rows) {
      const { subs, noSubreddit, total } = A.subredditStats(rows);
      const card = el("section", { class: "an-card" }, el("h3", { text: "Subreddits" }));
      if (!total) return card.append(el("div", { class: "an-sub", text: "No Reddit links in these messages." })), card;
      const TOP = 15;
      const notes = [`${total.toLocaleString()} Reddit link${total === 1 ? "" : "s"}`,
        subs.length ? `${subs.length.toLocaleString()} subreddit${subs.length === 1 ? "" : "s"}` : null,
        noSubreddit ? `${noSubreddit.toLocaleString()} without one (short links, images, profiles, chats)` : null].filter(Boolean).join(" · ");
      card.append(el("div", { class: "an-sub", text: notes }));
      if (subs.length) {
        card.append(this.barList(subs, (it) => el("div", { class: "an-name" }, el("span", { text: `r/${it.name}`, title: `r/${it.name}` })), "var(--k-link)", TOP, undefined, (it) => AnalyticsView.quoted(`r/${it.name}`)));
        if (subs.length > TOP) card.append(el("div", { class: "an-sub", style: { marginTop: "6px" }, text: `and ${(subs.length - TOP).toLocaleString()} more` }));
      }
      return card;
    }

    // Most used words in text messages, sized by count. Links, mentions and emoji codes are skipped.
    wordCloud(rows) {
      const { words, distinct, total } = A.wordStats(rows, { limit: 80, common: this.common, merge: this.mergeStretched(), forms: this.stretchForms() });
      const toggle = el("label", { class: "an-check" }, el("input", { type: "checkbox", checked: this.common, onchange: (e) => { this.common = e.target.checked; this.render(); } }), "Include common words");
      const card = el("section", { class: "an-card" }, el("h3", { text: "Words" }));
      if (!words.length) return card.append(el("div", { class: "an-sub", text: "No text messages to count." })), card;
      card.append(el("div", { class: "an-sub", text: `${total.toLocaleString()} words, ${distinct.toLocaleString()} different · size shows how often · ` }, toggle));
      const W = this.width, H = Math.round(Math.min(320, Math.max(180, W * 0.5)));
      const g = svg("svg", { width: W, height: H, role: "img", "aria-label": "Most used words" });
      // Real text widths (bold, the panel's font), so neighbours never overlap.
      const ctx = document.createElement("canvas").getContext("2d");
      const family = getComputedStyle(this.body).fontFamily;
      const measure = (word, size) => { ctx.font = `600 ${size}px ${family}`; return ctx.measureText(word).width; };
      for (const p of A.cloudLayout(words, W, H, { measure })) {
        const tier = p.rank < words.length / 6 ? "var(--k-message)" : p.rank < words.length / 2 ? "var(--fg)" : "var(--muted)";
        const t = svg("text", { class: "word", x: p.x + p.w / 2, y: p.y + p.h * 0.78, "text-anchor": "middle", tabindex: "0",
          "aria-label": `${p.word}: ${p.count} ${p.count === 1 ? "time" : "times"}`, style: `fill:${tier};font-size:${p.size}px` }, p.word);
        this.hover(t, (n) => this.showTip(p.word, [[p.count, p.count === 1 ? "time" : "times"]], n));
        if (this.opts.onSearch) {
          const go = () => this.opts.onSearch(AnalyticsView.quoted(p.word));
          t.setAttribute("role", "button");
          t.addEventListener("click", go);
          t.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
        }
        g.append(t);
      }
      const table = el("table", {}, el("tr", {}, el("th", { text: "Word" }), el("th", { text: "Count" })),
        ...words.map((w) => el("tr", {}, el("td", { text: w.word }), el("td", { text: w.count.toLocaleString() }))));
      return card.append(g, el("details", {}, el("summary", { text: "Show as table" }), table)), card;
    }

    personLabel(sender) {
      const pic = this.app.avatar(sender), name = this.app.displayName(sender);
      return el("div", { class: "an-name" }, pic ? el("img", { class: "mini-avatar", src: pic, alt: "", loading: "lazy" }) : null, el("span", { text: name, title: name }));
    }

    // "45 s", "12 min", "2 h 10 min", "3 d 4 h".
    duration(ms) {
      const s = Math.round(ms / 1000);
      if (s < 60) return `${s} s`;
      const m = Math.round(s / 60);
      if (m < 60) return `${m} min`;
      const h = Math.floor(m / 60);
      if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
      return h % 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${Math.floor(h / 24)} d`;
    }

    // Who starts conversations and how fast people answer. Needs everyone's messages, so the From and
    // Kinds filters don't apply (the range does).
    conversations() {
      const rows = A.select(this.rows, { ...this.filter(false), from: "any" });
      const stats = A.conversationStats(rows);
      const card = el("section", { class: "an-card" }, el("h3", { text: "Conversations" }));
      if (stats.people.length < 2) return card.append(el("div", { class: "an-sub", text: "Needs messages from at least two people." })), card;
      const GAP = "3 hours";
      const ignored = this.from !== "any" || this.kinds.size ? " · ignores the From and Kinds filters" : "";
      card.append(el("div", { class: "an-sub", text: `${stats.conversations.toLocaleString()} conversations · a pause of ${GAP} starts a new one · ${stats.turns.toLocaleString()} turns (a run of messages from one person) · typically ${Math.round(stats.medianTurns)} turns, ${Math.round(stats.medianMessages)} messages over ${this.duration(stats.medianDuration)}${ignored}` }));
      const TOP = 8, label = (it) => this.personLabel(it.sender), pick = (it) => this.fromQuery(it.sender);
      const started = stats.people.filter((p) => p.started).map((p) => ({ ...p, count: p.started })).sort((a, b) => b.count - a.count);
      const replies = stats.people.filter((p) => p.replyCount).map((p) => ({ ...p, count: p.replyMedian })).sort((a, b) => a.count - b.count);
      const turns = stats.people.filter((p) => p.messages).map((p) => ({ ...p, count: p.turn })).sort((a, b) => b.count - a.count);
      card.append(el("div", { class: "an-two" },
        el("div", {}, el("h4", { text: "Starts conversations" }), this.barList(started, label, "var(--k-message)", TOP, undefined, pick)),
        el("div", {}, el("h4", { text: "Typical reply time" }), replies.length ? this.barList(replies, label, "var(--k-message)", TOP, (n) => this.duration(n), pick) : el("div", { class: "an-sub", text: "No replies yet." })),
        el("div", {}, el("h4", { text: "Messages in a row" }), this.barList(turns, label, "var(--k-message)", TOP, (n) => n.toFixed(1), pick))));
      const name = (s) => this.app.displayName(s);
      card.append(el("details", {}, el("summary", { text: "Show as table" }), el("table", {},
        el("tr", {}, el("th", { text: "Person" }), el("th", { text: "Started" }), el("th", { text: "Turns" }), el("th", { text: "Replies" }), el("th", { text: "Median reply" }), el("th", { text: "In a row" })),
        ...stats.people.map((p) => el("tr", {}, el("td", { text: name(p.sender) }), el("td", { text: p.started.toLocaleString() }), el("td", { text: p.turns.toLocaleString() }), el("td", { text: p.replyCount.toLocaleString() }),
          el("td", { text: p.replyMedian == null ? "–" : this.duration(p.replyMedian) }), el("td", { text: p.turn.toFixed(1) }))))));
      return card;
    }

    // Words per message (per person and overall spread) and the most used emoji, in text messages.
    lengthAndEmoji(rows) {
      const len = A.lengthStats(rows), emo = A.emojiStats(rows);
      const card = el("section", { class: "an-card" }, el("h3", { text: "Message length & emoji" }));
      if (!len.total) return card.append(el("div", { class: "an-sub", text: "No text messages to measure." })), card;
      card.append(el("div", { class: "an-sub", text: `${len.avg.toFixed(1)} words per message on average · ${emo.total ? `${emo.total.toLocaleString()} emoji, ${emo.distinct.toLocaleString()} different` : "no emoji in these messages"}` }));
      const people = len.people.map((p) => ({ ...p, count: p.avg }));
      const spread = len.buckets.map((b) => ({ ...b, count: b.count }));
      const emojiLabel = (it) => el("div", { class: "an-name" }, el("span", { text: it.emoji, title: it.emoji }));
      card.append(el("div", { class: "an-two" },
        el("div", {}, el("h4", { text: "Words per message" }), this.barList(people, (it) => this.personLabel(it.sender), "var(--k-message)", 8, (n) => n.toFixed(1), (it) => this.fromQuery(it.sender))),
        el("div", {}, el("h4", { text: "Message length (words)" }), this.barList(spread, (it) => el("div", { class: "an-name" }, el("span", { text: it.label })), "var(--k-message)", 6, undefined, (it) => `words:${it.label.replace("\u2013", "-")}`)),
        emo.top.length ? el("div", {}, el("h4", { text: "Most used emoji" }), this.barList(emo.top.map((e) => ({ ...e, count: e.count })), emojiLabel, "var(--k-message)", 10, undefined, (it) => it.emoji)) : null));
      return card;
    }

    reactions(rows) {
      const { byKey, received } = A.reactionStats(rows);
      if (!byKey.length) return el("section", { class: "an-card" }, el("h3", { text: "Reactions" }), el("div", { class: "an-sub", text: "No reactions on these messages." }));
      const list = (items, label, pick) => this.barList(items, label, "var(--k-message)", 8, undefined, pick);
      const reactionQuery = (it) => { const info = BRC.snoomoji.get(it.key); return `reaction:${info ? info.name : it.key}`; };
      const receivedQuery = (it) => `${it.sender === this.app.selfUserId() ? "from:me" : `from:${AnalyticsView.quoted(this.app.displayName(it.sender))}`} has:reaction`;
      const snoo = (it) => {
        const info = BRC.snoomoji.get(it.key);
        const name = info ? info.name.replace(/_/g, " ") : "reaction";
        return el("div", { class: "an-name" }, el("img", { class: "snoo", src: BRC.snoomoji.url(it.key), alt: "", loading: "lazy" }), el("span", { text: name }));
      };
      const person = (it) => this.personLabel(it.sender);
      const total = byKey.reduce((n, r) => n + r.count, 0);
      return el("section", { class: "an-card" }, el("h3", { text: "Reactions" }),
        el("div", { class: "an-sub", text: `${total.toLocaleString()} reactions on these messages` }),
        el("div", { class: "an-two" },
          el("div", {}, el("h4", { text: "Most used" }), list(byKey, snoo, reactionQuery)),
          el("div", {}, el("h4", { text: "Most received" }), list(received, person, receivedQuery))));
    }
  }

  BRC.AnalyticsView = AnalyticsView;
})(globalThis.BRC || (globalThis.BRC = {}));
