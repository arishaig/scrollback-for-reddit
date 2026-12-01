// Icons. The extension ships only original artwork (simple outline icons below). At runtime
// it uses Reddit's own icon set so the UI matches the native chat: the background script
// extracts the named icons from the Reddit bundles this page loaded (src/background.js),
// and they're sanitized and cached here. If that's unavailable, the originals stay.
(function (BRC) {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";
  const CACHE_KEY = "brc:reddit-icons:v1";
  const MAX_AGE = 7 * 24 * 3600 * 1000;

  // Original fallback icons (20×20, drawn as strokes).
  const FALLBACK = {
    search: '<circle cx="8.5" cy="8.5" r="5.5"/><path d="M12.6 12.6 17 17"/>',
    image: '<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><circle cx="7" cy="8" r="1.5"/><path d="m3 15 4.5-4.5 3 3 2.5-2.5 4.5 4.5"/>',
    link: '<path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-1 1"/><path d="M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l1-1"/>',
    download: '<path d="M10 3v9.5"/><path d="m6 9 4 4 4-4"/><path d="M4 16.5h12"/>',
    chat: '<path d="M4 4h12a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 14H9l-4 3v-3H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 4Z"/>',
    close: '<path d="M5 5l10 10M15 5 5 15"/>',
    "caret-left": '<path d="m12 5-5 5 5 5"/>',
    "caret-right": '<path d="m8 5 5 5-5 5"/>',
    "caret-down": '<path d="m5 8 5 5 5-5"/>',
    "play-fill": '<path d="M6 4.5v11l9-5.5z" fill="currentColor" stroke="none"/>',
    gif: '<rect x="1.5" y="5" width="17" height="10" rx="2"/><path d="M7.3 8.2H5.6v3.6h1.7V10.2H6.5M9.5 8.2v3.6M11.8 11.8V8.2h2.1M11.8 10h1.6"/>',
    "sentiment-good": '<circle cx="10" cy="10" r="7.5"/><path d="M7 12a3.5 3.5 0 0 0 6 0"/><circle cx="7.5" cy="8" r=".9" fill="currentColor" stroke="none"/><circle cx="12.5" cy="8" r=".9" fill="currentColor" stroke="none"/>',
    reply: '<path d="M8 5 3.5 9.5 8 14"/><path d="M4 9.5h7a5 5 0 0 1 5 5V16"/>',
    delete: '<path d="M3.5 5.5h13M8 5.5V4h4v1.5M5 5.5l.8 11h8.4l.8-11"/>',
    refresh: '<path d="M16 10a6 6 0 1 1-1.8-4.3"/><path d="M16 3.5V7h-3.5"/>',
    external: '<path d="M11 3.5h5.5V9M16.5 3.5 9 11"/><path d="M14.5 12v3.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1H8"/>',
  };

  // Original calendar (the chat bundle has none), filled like Reddit's icons.
  const CALENDAR = '<path d="M15.5 3.1h-1.6V1.9a.9.9 0 1 0-1.8 0v1.2H7.9V1.9a.9.9 0 1 0-1.8 0v1.2H4.5A2.4 2.4 0 0 0 2.1 5.5v10A2.4 2.4 0 0 0 4.5 17.9h11a2.4 2.4 0 0 0 2.4-2.4v-10a2.4 2.4 0 0 0-2.4-2.4Zm.6 12.4a.6.6 0 0 1-.6.6h-11a.6.6 0 0 1-.6-.6V8.4h12.2v7.1Zm0-8.9H3.9V5.5a.6.6 0 0 1 .6-.6h11a.6.6 0 0 1 .6.6v1.1Z"/><path d="M6.5 11.3a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm3.5 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm3.5 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm-7 3.4a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm3.5 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"/>';

  // Originals that are never swapped for Reddit's (it has no matching icon we can rely on).
  const ORIGINAL_ONLY = {
    chart: '<path d="M3 16.5h14"/><path d="M5.5 13.5v-4M9 13.5v-8M12.5 13.5v-6M16 13.5V10"/>',
    settings: '<path d="M3 6h8M15 6h2M3 14h2M9 14h8"/><circle cx="13" cy="6" r="2"/><circle cx="7" cy="14" r="2"/>',
    keyboard: '<rect x="2" y="5" width="16" height="10" rx="2"/><path d="M5 8.5h.01M8 8.5h.01M11 8.5h.01M14 8.5h.01M5.5 12h9"/>',
  };

  // Our name -> Reddit icon name ("download" is Reddit's upload icon, flipped).
  const REDDIT_NAME = { download: "upload" };
  const redditName = (name) => REDDIT_NAME[name] || name;
  const NAMES = Object.keys(FALLBACK);

  let reddit = {}; // our name -> sanitized Reddit markup

  // ---- sanitizing (markup comes from fetched page assets: treat as untrusted) ----------
  const TAGS = new Set(["path", "g", "defs", "clipPath", "circle", "rect", "ellipse", "polygon", "polyline", "line"]);
  const ATTRS = new Set(["d", "fill-rule", "clip-rule", "clip-path", "id", "transform", "cx", "cy", "r", "rx", "ry", "x", "y",
    "width", "height", "points", "x1", "y1", "x2", "y2", "fill", "opacity", "fill-opacity"]);
  const SAFE_VALUE = {
    "clip-path": /^url\(#[\w-]{1,40}\)$/,
    fill: /^(none|currentColor|#[0-9a-fA-F]{3,8})$/,
    transform: /^[a-zA-Z0-9\s.,()-]{0,200}$/,
    id: /^[\w-]{1,40}$/,
  };
  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  function sanitize(markup) {
    if (typeof markup !== "string" || !markup || markup.length > 20000) return null;
    const doc = parser.parseFromString(`<svg xmlns="${NS}">${markup}</svg>`, "image/svg+xml");
    if (doc.getElementsByTagName("parsererror").length) return null;
    const walk = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType !== 1) { child.remove(); continue; }
        if (child.namespaceURI !== NS || !TAGS.has(child.localName)) { child.remove(); continue; }
        for (const attr of [...child.attributes]) {
          const rule = SAFE_VALUE[attr.name];
          const ok = ATTRS.has(attr.name) && !attr.namespaceURI && (rule ? rule.test(attr.value) : !/[<>"]|url\(|javascript:/i.test(attr.value));
          if (!ok) child.removeAttribute(attr.name);
        }
        walk(child);
      }
    };
    walk(doc.documentElement);
    const out = [...doc.documentElement.childNodes].map((n) => serializer.serializeToString(n)).join("");
    return /<(path|circle|rect|ellipse|polygon|polyline|line)\b/.test(out) ? out : null;
  }

  // ---- rendering ---------------------------------------------------------------------
  const templates = new Map();
  let uid = 0;

  function template(name) {
    const fromReddit = name in reddit;
    const key = `${fromReddit ? "r" : "f"}:${name}`;
    if (!templates.has(key)) {
      const markup = name === "calendar" ? CALENDAR : fromReddit ? reddit[name] : FALLBACK[name] || ORIGINAL_ONLY[name];
      if (!markup) throw new Error(`unknown icon ${name}`);
      const doc = parser.parseFromString(`<svg xmlns="${NS}" viewBox="0 0 20 20">${markup}</svg>`, "image/svg+xml");
      const svg = doc.documentElement;
      if (fromReddit || name === "calendar") {
        svg.setAttribute("fill", "currentColor");
        if (fromReddit && name === "download") svg.setAttribute("transform", "scale(1,-1)");
      } else {
        for (const [k, v] of [["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "1.6"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"]]) svg.setAttribute(k, v);
      }
      templates.set(key, svg);
    }
    return templates.get(key);
  }

  // Ids inside an icon (e.g. clipPath) must be unique per document.
  function uniquifyIds(svg) {
    const ids = svg.querySelectorAll("[id]");
    if (!ids.length) return;
    const suffix = `-brc${++uid}`;
    const map = new Map();
    for (const el of ids) { map.set(el.id, el.id + suffix); el.id += suffix; }
    for (const el of svg.querySelectorAll("[clip-path]")) {
      const m = /^url\(#([\w-]+)\)$/.exec(el.getAttribute("clip-path"));
      if (m && map.has(m[1])) el.setAttribute("clip-path", `url(#${map.get(m[1])})`);
    }
  }

  function fill(svg, name) {
    const t = template(name);
    svg.replaceChildren(...[...t.childNodes].map((n) => document.importNode(n, true)));
    for (const a of ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "transform"]) {
      if (t.hasAttribute(a)) svg.setAttribute(a, t.getAttribute(a)); else svg.removeAttribute(a);
    }
    uniquifyIds(svg);
  }

  // icon("search") -> <svg class="icon" aria-hidden="true">, sized by CSS.
  function icon(name, { size, label } = {}) {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("class", `icon icon-${name}`);
    svg.dataset.icon = name;
    if (size) { svg.setAttribute("width", size); svg.setAttribute("height", size); }
    if (label) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", label); }
    else svg.setAttribute("aria-hidden", "true");
    fill(svg, name);
    return svg;
  }

  // Re-renders already-drawn icons (e.g. once Reddit's set has loaded).
  function refreshIcons(root) {
    for (const svg of root.querySelectorAll("svg[data-icon]")) fill(svg, svg.dataset.icon);
  }

  function useRedditIcons(raw) {
    const next = {};
    for (const name of NAMES) {
      const clean = sanitize(raw[redditName(name)]);
      if (clean) next[name] = clean;
    }
    reddit = next;
    for (const k of [...templates.keys()]) templates.delete(k);
    return Object.keys(next).length;
  }

  // ---- loading Reddit's set ---------------------------------------------------------
  function bundleUrls() {
    const urls = new Set();
    const ok = (u) => typeof u === "string" && /^https:\/\/www\.redditstatic\.com\//.test(u);
    for (const s of document.querySelectorAll("script[src], link[rel=modulepreload][href], link[rel=preload][as=script][href]")) {
      const u = s.src || s.href;
      if (ok(u)) urls.add(u);
    }
    try {
      for (const e of performance.getEntriesByType("resource")) if (e.initiatorType === "script" || /\.js|\/js\//.test(e.name)) if (ok(e.name)) urls.add(e.name);
    } catch { /* unavailable */ }
    return [...urls];
  }

  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); } catch { return null; }
  }

  function writeCache(icons) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), icons })); } catch { /* storage full/blocked */ }
  }

  /**
   * Uses cached Reddit icons immediately (sync, no flicker), then refreshes from the page's
   * bundles when the cache is missing, incomplete or old. Resolves to true if the set changed.
   */
  async function loadRedditIcons({ sendMessage } = {}) {
    const cached = readCache();
    if (cached && cached.icons) useRedditIcons(cached.icons);
    const complete = cached && cached.icons && NAMES.every((n) => cached.icons[redditName(n)]);
    if (complete && Date.now() - cached.at < MAX_AGE) return !!cached;
    const api = globalThis.browser || globalThis.chrome;
    const send = sendMessage || (api && api.runtime && api.runtime.sendMessage && ((m) => api.runtime.sendMessage(m)));
    if (!send) return !!cached;
    const urls = bundleUrls();
    if (!urls.length) return !!cached;
    try {
      const res = await send({ type: "brc:reddit-icons", urls, names: [...new Set(NAMES.map(redditName))] });
      const fresh = { ...(cached && cached.icons), ...((res && res.icons) || {}) };
      if (!useRedditIcons(fresh)) return false;
      writeCache(fresh);
      return true;
    } catch {
      return !!cached;
    }
  }

  BRC.ui = Object.assign(BRC.ui || {}, { icon, refreshIcons, iconNames: [...NAMES, "calendar", ...Object.keys(ORIGINAL_ONLY)] });
  BRC.icons = { loadRedditIcons, sanitize, useRedditIcons, bundleUrls, FALLBACK };
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
