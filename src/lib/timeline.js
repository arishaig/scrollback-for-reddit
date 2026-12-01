// Timeline helpers for the history reader: day index, date lookup, calendar
// grid, and link/media extraction. Pure functions, shared with the tests.
(function (BRC) {
  "use strict";

  const dayKey = (ts) => { const d = new Date(ts); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
  const monthKey = (ts) => { const d = new Date(ts); return d.getFullYear() * 100 + d.getMonth() + 1; };

  // items must be sorted oldest first. Returns per-day first index and counts.
  function dayIndex(items) {
    return extendDayIndex({ first: new Map(), counts: new Map(), months: new Map() }, items, 0);
  }

  // Adds items[start..] to an index built from items[0..start) (items appended at the end,
  // still oldest first). Live appends use this instead of a full pass (~13 ms at 60k).
  function extendDayIndex(days, items, start) {
    const { first, counts, months } = days;
    for (let i = start; i < items.length; i++) {
      const ts = items[i].ts;
      const k = dayKey(ts);
      if (!first.has(k)) first.set(k, i);
      counts.set(k, (counts.get(k) || 0) + 1);
      const mk = monthKey(ts);
      months.set(mk, (months.get(mk) || 0) + 1);
    }
    return days;
  }

  // Display order of the timeline: by time, so thread replies (which have no main-timeline
  // seq) sit among the messages around them; main seq and event id break ties.
  const compareTimeline = (a, b) =>
    a.ts - b.ts || (a.mainSeq ?? 0) - (b.mainSeq ?? 0) || (a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0);

  // Index of the first item with ts >= t (items sorted by ts); items.length if none.
  function firstIndexAtOrAfter(items, t) {
    let lo = 0, hi = items.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (items[mid].ts < t) lo = mid + 1; else hi = mid; }
    return lo;
  }

  // Weeks (Monday-first) of a month as arrays of 7 day numbers or null.
  function monthGrid(year, month /* 0-based */) {
    const firstDow = (new Date(year, month, 1).getDay() + 6) % 7;
    const days = new Date(year, month + 1, 0).getDate();
    const cells = Array(firstDow).fill(null);
    for (let d = 1; d <= days; d++) cells.push(d);
    while (cells.length % 7) cells.push(null);
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  }

  const URL_RE = /\bhttps?:\/\/[^\s<>"]+/gi;
  const TRAILING = /[.,;:!?)\]}'"]+$/;

  // Reddit's hosts: reddit.com and its subdomains (www, old, new, np, m…), and redd.it
  // (short links, i./v./preview. media). Subreddit from a /r/<name> path, as Reddit spells
  // names: 2–21 letters, digits or underscores.
  const REDDIT_HOST = /(^|\.)(reddit\.com|redd\.it)$/i;
  const SUBREDDIT_PATH = /^\/r\/([A-Za-z0-9_]{2,21})(?:\/|$)/;
  function redditInfo(u) {
    if (!REDDIT_HOST.test(u.hostname)) return { reddit: false };
    const m = SUBREDDIT_PATH.exec(u.pathname);
    return m ? { reddit: true, subreddit: m[1] } : { reddit: true };
  }

  // Every link in a text, in order, as spans { s, e, url, host, reddit, subreddit?, mention? }:
  // http(s) URLs, plus bare "r/name" mentions, which Reddit autolinks to the subreddit.
  function findLinks(text) {
    text = String(text || "");
    const out = [];
    for (const m of text.matchAll(URL_RE)) {
      let url = m[0];
      // Drop trailing punctuation, but keep a ")" that closes a "(" inside the URL.
      while (TRAILING.test(url)) {
        const last = url[url.length - 1];
        if (last === ")" && (url.match(/\(/g) || []).length >= (url.match(/\)/g) || []).length) break;
        url = url.slice(0, -1);
      }
      try {
        const u = new URL(url);
        out.push({ s: m.index, e: m.index + url.length, url: u.href, host: u.hostname.replace(/^www\./, ""), ...redditInfo(u) });
      } catch { /* not a valid URL */ }
    }
    const inUrl = (i) => out.some((l) => i >= l.s && i < l.e);
    for (const m of text.matchAll(BRC.SUBREDDIT_MENTION)) {
      if (inUrl(m.index)) continue;
      out.push({ s: m.index, e: m.index + m[0].length, url: `https://www.reddit.com/r/${m[1]}/`, host: "reddit.com", reddit: true, subreddit: m[1], mention: true });
    }
    return out.sort((a, b) => a.s - b.s);
  }

  const extractLinks = (body) => findLinks(body);

  // Links and media entries, newest first. Each: { index, kind, url?, host?, label }.
  function attachments(items) {
    const out = [];
    for (let i = items.length - 1; i >= 0; i--) {
      const m = items[i];
      if (m.kind === "system") continue;
      const kind = BRC.mediaKind(m);
      if (kind) out.push({ index: i, kind, label: m.body });
      for (const l of extractLinks(m.body)) out.push({ index: i, kind: "link", url: l.url, host: l.host, reddit: l.reddit, subreddit: l.subreddit, label: l.url });
    }
    return out;
  }

  Object.assign(BRC, { dayKey, monthKey, compareTimeline, dayIndex, extendDayIndex, firstIndexAtOrAfter, monthGrid, findLinks, extractLinks, attachments });
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
