// Background script (Chrome service worker / Firefox event page).
//
// Fetches Reddit's own chat JavaScript bundles (the redditstatic.com URLs the chat page
// already loaded, so normally straight from the HTTP cache) and extracts named icons from
// Reddit's icon set, so the extension can match the native UI without shipping Reddit's
// artwork. Runs here because extension pages aren't subject to the page's CSP, and the
// host permission covers CORS. Returns raw markup; the content script sanitizes it.
(function () {
  "use strict";

  const ALLOWED_URL = /^https:\/\/www\.redditstatic\.com\/[^\s]*$/;
  const ICON_DEF = /`(<(?:path|g)\b[^`]{0,20000})`\s*,\s*`0 0 20 20`\s*,\s*`([a-z0-9-]{1,40})`/g;

  // name -> markup for the requested names, first occurrence wins.
  function extractIcons(texts, names) {
    const wanted = new Set(names);
    const out = {};
    for (const text of texts) {
      if (typeof text !== "string") continue;
      for (const m of text.matchAll(ICON_DEF)) {
        if (wanted.has(m[2]) && !(m[2] in out)) out[m[2]] = m[1];
      }
      if (Object.keys(out).length === wanted.size) break;
    }
    return out;
  }

  async function fetchIcons(urls, names) {
    const list = [...new Set(urls)].filter((u) => typeof u === "string" && ALLOWED_URL.test(u)).slice(0, 40);
    const texts = await Promise.all(list.map((u) =>
      fetch(u, { cache: "force-cache", credentials: "omit" }).then((r) => (r.ok ? r.text() : "")).catch(() => "")));
    return extractIcons(texts, names);
  }

  const api = globalThis.browser || globalThis.chrome;
  if (api && api.runtime && api.runtime.onMessage) {
    api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || msg.type !== "brc:reddit-icons" || !Array.isArray(msg.urls) || !Array.isArray(msg.names)) return undefined;
      fetchIcons(msg.urls, msg.names.slice(0, 60)).then((icons) => sendResponse({ icons }), () => sendResponse({ icons: {} }));
      return true; // async response
    });
  }

  if (typeof module !== "undefined") module.exports = { extractIcons, fetchIcons, ALLOWED_URL };
})();
