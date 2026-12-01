// Chat analytics: counts by kind over time, per sender, by hour and weekday, and reactions.
// Pure functions over timeline records, shared with the tests.
(function (BRC) {
  "use strict";

  // Fixed order: it is the chart colour order too (colour follows the kind, never its rank).
  const KINDS = ["message", "photo", "gif", "video", "sticker", "file", "link"];
  const DAY = 86400000;

  // Common English words the word cloud can leave out.
  const STOP = new Set(("about above after again all also and any are aren't because been before being below between both but can can't cannot could couldn't did didn't does doesn't doing don't down during each few for from further get got had hadn't has hasn't have haven't having her here hers him his how i'd i'll i'm i've into is isn't it's its just like more most much must my myself new not now off once one only other our out over own really same she she's should shouldn't some such than that that's the their them then there there's these they they're this those through too under until very was wasn't way were weren't what what's when where which while who whom why will with won't would wouldn't yeah yes you you'd you'll you're you've your yours yourself lol").split(" "));
  const WORD = /\p{L}[\p{L}\p{N}]*(?:'\p{L}+)?/gu;
  // Links, u/ and r/ mentions and :emoji: codes are not words.
  const NOT_WORDS = new RegExp(`${BRC.LINK.source}|\\/?u\\/\\w+|:[a-z0-9_]+:`, "gi");

  // Lower-cased words (2+ letters) of a message body, in order. wordStats shows 3+ letters, plus the
  // 2-letter ones a stretched-word form (below) maps onto.
  function wordsOf(body) {
    const out = [];
    for (const w of (body || "").replace(NOT_WORDS, " ").replace(/\u2019/g, "'").toLowerCase().match(WORD) || []) if (w.length >= 2) out.push(w);
    return out;
  }

  const clean = (body) => (body || "").replace(NOT_WORDS, " ");
  // Words of any length: the message length.
  const wordCount = (body) => (clean(body).match(WORD) || []).length;
  // Unicode emoji (with skin tones, variation selectors and joiners) and :custom_name: codes, in order.
  const EMOJI = new RegExp("\\p{Extended_Pictographic}(?:\\uFE0F|\\u200D\\p{Extended_Pictographic}|[\\u{1F3FB}-\\u{1F3FF}])*|(?<![\\w:]):[a-z][a-z0-9_]*:(?![\\w:])", "giu");
  const emojiOf = (body) => (body || "").match(EMOJI) || [];

  // One row per message: what the charts count. `message` is a text message; media count as
  // their kind; links are counted separately (a text message with a link is message + link).
  // `cache` (a WeakMap) reuses rows for unchanged records: live updates replace a changed
  // record with a new object, so identity is a safe key.
  function prepare(items, { isBlocked = () => false, cache = null } = {}) {
    const rows = [];
    for (const m of items) {
      if (!m || m.kind === "system" || m.deleted || isBlocked(m.sender)) continue;
      let row = cache && cache.get(m);
      if (!row) {
        const media = BRC.mediaKind(m);
        const kind = media === "audio" ? "file" : media || "message";
        const found = kind === "message" ? BRC.extractLinks(m.body) : [];
        const links = found.length;
        // Reddit links: subreddit name per link, null when the link has none (redd.it, images…).
        const reddit = found.filter((l) => l.reddit).map((l) => l.subreddit || null);
        let reactions = 0;
        for (const r of m.reactions || []) reactions += r.count;
        row = { ts: m.ts, sender: m.sender, kind, links, reddit: reddit.length ? reddit : null, reactions, reactionList: m.reactions || null,
          words: kind === "message" ? wordsOf(m.body) : null,
          len: kind === "message" ? wordCount(m.body) : null, emoji: kind === "message" ? emojiOf(m.body) : null };
        if (cache) cache.set(m, row);
      }
      rows.push(row);
    }
    return rows;
  }

  // filter: { from: "any" | "me" | "others" | userId, self, kinds: Set (empty = all), start, end }
  function select(rows, { from = "any", self = null, kinds = new Set(), start = -Infinity, end = Infinity } = {}) {
    const all = !kinds.size;
    return rows.filter((r) => {
      if (r.ts < start || r.ts >= end) return false;
      if (from === "me" ? r.sender !== self : from === "others" ? r.sender === self : from !== "any" && r.sender !== from) return false;
      return all || kinds.has(r.kind) || (r.links > 0 && kinds.has("link"));
    });
  }

  // Counts one row contributes, per kind, under the kinds filter.
  function countsOf(r, kinds, out) {
    const all = !kinds.size;
    if (all || kinds.has(r.kind)) out[r.kind]++;
    if (r.links && (all || kinds.has("link"))) out.link += r.links;
    return out;
  }
  const emptyCounts = () => Object.fromEntries(KINDS.map((k) => [k, 0]));
  const total = (c) => KINDS.reduce((n, k) => n + c[k], 0);

  // Start of the local day / Monday-first week / month containing ts.
  function bucketStart(ts, unit) {
    const d = new Date(ts);
    if (unit === "month") return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    if (unit === "week") day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
    return day.getTime();
  }
  function nextBucket(t, unit) {
    const d = new Date(t);
    if (unit === "month") return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (unit === "week" ? 7 : 1)).getTime();
  }
  function autoUnit(spanMs) {
    if (spanMs <= 60 * DAY) return "day";
    if (spanMs <= 548 * DAY) return "week";
    return "month";
  }

  // Buckets from the first to the last selected row (empty buckets included), oldest first.
  function bucketize(rows, unit, kinds = new Set()) {
    if (!rows.length) return [];
    let lo = Infinity, hi = -Infinity;
    for (const r of rows) { if (r.ts < lo) lo = r.ts; if (r.ts > hi) hi = r.ts; }
    const buckets = [];
    for (let t = bucketStart(lo, unit); t <= hi; t = nextBucket(t, unit)) {
      buckets.push({ t, end: nextBucket(t, unit), counts: emptyCounts() });
    }
    // Binary search over bucket starts (no Date work per row; ~60k rows in a few ms).
    for (const r of rows) {
      let a = 0, b = buckets.length - 1;
      while (a < b) { const mid = (a + b + 1) >> 1; if (buckets[mid].t <= r.ts) a = mid; else b = mid - 1; }
      countsOf(r, kinds, buckets[a].counts);
    }
    for (const b of buckets) b.total = total(b.counts);
    return buckets;
  }

  // [{ sender, total, counts }], most active first.
  function perSender(rows, kinds = new Set()) {
    const by = new Map();
    for (const r of rows) {
      let c = by.get(r.sender);
      if (!c) by.set(r.sender, (c = emptyCounts()));
      countsOf(r, kinds, c);
    }
    return [...by].map(([sender, counts]) => ({ sender, counts, total: total(counts) })).filter((s) => s.total > 0).sort((a, b) => b.total - a.total);
  }

  // 7×24 message counts in local time; row 0 is Monday.
  function hourByWeekday(rows) {
    const m = Array.from({ length: 7 }, () => new Array(24).fill(0));
    for (const r of rows) {
      const d = new Date(r.ts);
      m[(d.getDay() + 6) % 7][d.getHours()]++;
    }
    return m;
  }

  // byKey: [{ key, count }] most used first; received: [{ sender, count }] on each sender's messages.
  function reactionStats(rows) {
    const byKey = new Map(), received = new Map();
    for (const r of rows) {
      if (!r.reactions) continue;
      received.set(r.sender, (received.get(r.sender) || 0) + r.reactions);
      for (const x of r.reactionList) byKey.set(x.key, (byKey.get(x.key) || 0) + x.count);
    }
    const sort = (map, name) => [...map].map(([k, count]) => ({ [name]: k, count })).sort((a, b) => b.count - a.count);
    return { byKey: sort(byKey, "key"), received: sort(received, "sender") };
  }

  // Reddit links by subreddit. Names group case-insensitively and show as first seen.
  // Returns { subs: [{ name, count }] most linked first, noSubreddit, total }.
  function subredditStats(rows) {
    const by = new Map();
    let noSubreddit = 0, total = 0;
    for (const r of rows) {
      if (!r.reddit) continue;
      for (const name of r.reddit) {
        total++;
        if (!name) { noSubreddit++; continue; }
        const k = name.toLowerCase();
        const cur = by.get(k);
        if (cur) cur.count++; else by.set(k, { name, count: 1 });
      }
    }
    return { subs: [...by.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)), noSubreddit, total };
  }

  // Stretched words ("yeeees", "aaaaahhhh", "mmmmmm"): any letter repeated 3+ times in a row.
  const STRETCH = /(\p{L})\1{2,}/u;
  const RUN = /(\p{L})\1+/gu;

  // Spellings the user fixes by hand. A word counts as a form when either
  //  - its letters, with every repeated run counted once, equal the form's ("mm", "mmmmmm" → "mmm"; "aaaaahh" → "ah"), or
  //  - the form repeats a 2 or 3 letter unit ("haha", "lol", "mhm") and the word repeats the same unit, starting
  //    anywhere in it and at least as long ("hahahahaha", "ahaha", "lolol" → "haha" / "lol"; "mhmhm" → "mhm").
  const DEFAULT_FORMS = ["mmm", "ah", "mhm", "haha", "hehe", "lol"];
  const squash = (w) => w.replace(/(\p{L})\1+/gu, "$1");
  const cleanForm = (t) => { const w = String(t || "").trim().toLowerCase(); return /^\p{L}{2,30}$/u.test(w) ? w : null; };
  // Smallest unit length (2 or 3) the word repeats, 0 if it doesn't.
  const periodOf = (w) => { for (let p = 2; p <= 3 && p < w.length; p++) if ([...w].every((c, i) => i + p >= w.length || c === w[i + p])) return p; return 0; };
  // form(word) → the form it counts as, or undefined. Answers are remembered per word.
  function formMatcher(forms) {
    const exact = new Map(), cyclic = [], seen = new Map();
    for (const f of forms) {
      if (!exact.has(squash(f))) exact.set(squash(f), f);
      const p = periodOf(f);
      if (p) cyclic.push({ f, p, unit: f.slice(0, p) + f.slice(0, p) });
    }
    return (w) => {
      if (seen.has(w)) return seen.get(w);
      let hit = exact.get(squash(w));
      if (!hit) {
        for (const c of cyclic) {
          if (w.length >= c.f.length && periodOf(w) === c.p && c.unit.includes(w.slice(0, c.p))) { hit = c.f; break; }
        }
      }
      seen.set(w, hit);
      return hit;
    };
  }

  // The saved list (JSON text) as forms; null or unreadable gives the defaults, and an empty list stays empty.
  function parseForms(text) {
    try {
      const a = JSON.parse(text);
      if (Array.isArray(a)) return [...new Set(a.map(cleanForm).filter(Boolean))];
    } catch { /* not saved yet */ }
    return [...DEFAULT_FORMS];
  }

  // Maps stretched words onto one spelling so variants count together. Each repeated run is tried as 1 or 2
  // letters ("yeeees" → "yes" or "yees"); the candidate that is itself a word in these messages (the most used
  // one) wins, so "cooool" joins "cool". With no such word the run is capped at 3 ("mmmmmm" → "mmm",
  // "aaaaahhhh" → "aaahhh"), which still groups every length of the same stretch.
  function stretchMap(counts) {
    const map = new Map();
    for (const w of counts.keys()) {
      if (!STRETCH.test(w)) continue;
      const runs = [...w.matchAll(RUN)].filter((m) => m[0].length >= 3).slice(0, 4);
      let best = null, bestN = 0;
      for (let mask = 0; mask < 1 << runs.length; mask++) {
        let out = "", at = 0;
        runs.forEach((m, i) => { out += w.slice(at, m.index) + m[1].repeat(((mask >> i) & 1) + 1); at = m.index + m[0].length; });
        out += w.slice(at);
        const n = STRETCH.test(out) ? 0 : counts.get(out) || 0;
        if (n > bestN) { best = out; bestN = n; }
      }
      map.set(w, best || w.replace(RUN, (m, c) => (m.length > 3 ? c.repeat(3) : m)));
    }
    return map;
  }

  // Most used words in text messages: [{ word, count }]. `common` keeps the stop words; `merge` counts stretched
  // spellings together (see stretchMap).
  function wordStats(rows, { limit = 60, common = false, merge = false, forms = DEFAULT_FORMS } = {}) {
    const by = new Map();
    let total = 0;
    let stretch = null;
    const formOf = merge ? formMatcher(forms) : () => undefined;
    if (merge) {
      const counts = new Map();
      for (const r of rows) if (r.words) for (const w of r.words) counts.set(w, (counts.get(w) || 0) + 1);
      stretch = stretchMap(counts);
    }
    for (const r of rows) {
      if (!r.words) continue;
      for (let w of r.words) {
        const form = formOf(w);
        if (form) w = form;
        else if (w.length < 3) continue;
        else if (stretch && stretch.has(w)) w = stretch.get(w);
        total++;
        if (!common && STOP.has(w)) continue;
        by.set(w, (by.get(w) || 0) + 1);
      }
    }
    const words = [...by].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
    return { words: words.slice(0, limit), distinct: by.size, total };
  }

  const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

  // A turn is a run of consecutive messages from one sender, ended by someone else's message. Returns the first
  // row of each turn (rows in any order; the filtered sequence decides what is adjacent), so counting these rows
  // counts turns.
  function turnRows(rows) {
    const out = [];
    let prev = null;
    for (const r of [...rows].sort((a, b) => a.ts - b.ts)) {
      if (!prev || r.sender !== prev) out.push(r);
      prev = r.sender;
    }
    return out;
  }

  // Conversations: a pause of `gap` or more starts a new one. A reply is the first message of a run by someone
  // other than the previous run's sender, inside the same conversation; its latency is measured from the last
  // message of that previous run.
  function conversationStats(rows, { gap = 3 * 3600000 } = {}) {
    const sorted = [...rows].sort((a, b) => a.ts - b.ts);
    const by = new Map();
    const person = (s) => { let p = by.get(s); if (!p) by.set(s, (p = { sender: s, started: 0, messages: 0, runs: 0, latencies: [] })); return p; };
    const sizes = [], spans = [], turnSizes = [];
    let prev = null, first = 0, count = 0, turns = 0;
    const close = (last) => { if (prev) { sizes.push(count); turnSizes.push(turns); spans.push(last.ts - first); } };
    for (const r of sorted) {
      const p = person(r.sender);
      p.messages++;
      if (!prev || r.ts - prev.ts >= gap) {
        close(prev);
        p.started++; p.runs++; first = r.ts; count = 0; turns = 1;
      } else if (r.sender !== prev.sender) {
        p.runs++; turns++; p.latencies.push(r.ts - prev.ts);
      }
      count++;
      prev = r;
    }
    close(prev);
    const people = [...by.values()].map((p) => ({ sender: p.sender, started: p.started, messages: p.messages, turns: p.runs, replyCount: p.latencies.length,
      replyMedian: median(p.latencies), turn: p.runs ? p.messages / p.runs : 0 })).sort((a, b) => b.messages - a.messages);
    return { conversations: sizes.length, medianMessages: median(sizes), medianTurns: median(turnSizes), turns: turnSizes.reduce((n, t) => n + t, 0), medianDuration: median(spans), people };
  }

  const LENGTHS = [["1", 1], ["2–3", 3], ["4–7", 7], ["8–15", 15], ["16–31", 31], ["32+", Infinity]];
  // Message length in words: per person average and a distribution. Messages with no words (emoji only) are skipped.
  function lengthStats(rows) {
    const by = new Map(), buckets = LENGTHS.map(([label]) => ({ label, count: 0 }));
    let total = 0, words = 0;
    for (const r of rows) {
      if (!r.len) continue;
      total++; words += r.len;
      buckets[LENGTHS.findIndex(([, hi]) => r.len <= hi)].count++;
      const p = by.get(r.sender) || { sender: r.sender, messages: 0, words: 0 };
      p.messages++; p.words += r.len; by.set(r.sender, p);
    }
    const people = [...by.values()].map((p) => ({ sender: p.sender, messages: p.messages, avg: p.words / p.messages })).sort((a, b) => b.avg - a.avg);
    return { people, buckets, total, avg: total ? words / total : 0 };
  }

  // Most used emoji: [{ emoji, count, custom }], plus totals.
  function emojiStats(rows, { limit = 10 } = {}) {
    const by = new Map();
    let total = 0;
    for (const r of rows) for (const e of r.emoji || []) { total++; const k = e.toLowerCase(); by.set(k, (by.get(k) || 0) + 1); }
    const top = [...by].map(([emoji, count]) => ({ emoji, count, custom: /^:/.test(emoji) })).sort((a, b) => b.count - a.count || a.emoji.localeCompare(b.emoji));
    return { top: top.slice(0, limit), total, distinct: by.size };
  }

  // Places words (most used first) as horizontal text on an Archimedean spiral from the centre, skipping
  // overlaps and anything that doesn't fit. Returns [{ word, count, size, x, y, w, h, rank }] with (x, y)
  // the top-left of the box. Deterministic. `measure(word, size)` gives the real text width in px; without it
  // widths are estimated (0.6 em per glyph).
  function cloudLayout(words, width, height, { minSize = 11, maxSize = 44, measure = null } = {}) {
    if (!words.length) return [];
    const hi = words[0].count, lo = words[words.length - 1].count;
    const placed = [];
    const cx = width / 2, cy = height / 2;
    words.forEach((it, rank) => {
      const t = hi === lo ? 1 : (it.count - lo) / (hi - lo);
      const size = Math.round(minSize + (maxSize - minSize) * Math.pow(t, 0.6));
      const w = Math.ceil(measure ? measure(it.word, size) : it.word.length * size * 0.6) + 6, h = Math.ceil(size * 1.1) + 2;
      for (let a = 0, step = 0; step < 4000; step++, a += 0.35) {
        const r = 1.6 * a;
        const x = Math.round(cx + r * Math.cos(a) * 1.5 - w / 2), y = Math.round(cy + r * Math.sin(a) - h / 2);
        if (x < 0 || y < 0 || x + w > width || y + h > height) { if (r > width) break; continue; }
        if (placed.some((p) => x < p.x + p.w && p.x < x + w && y < p.y + p.h && p.y < y + h)) continue;
        placed.push({ word: it.word, count: it.count, size, x, y, w, h, rank });
        return;
      }
    });
    return placed;
  }

  BRC.analytics = { DEFAULT_FORMS, parseForms, turnRows, wordsOf, wordCount, emojiOf, conversationStats, lengthStats, emojiStats, wordStats, cloudLayout, KINDS, prepare, select, bucketStart, nextBucket, autoUnit, bucketize, perSender, hourByWeekday, reactionStats, subredditStats };
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
