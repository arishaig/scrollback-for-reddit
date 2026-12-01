// Text folding, query parsing and matching. Pure functions, shared by the
// content script and the Node tests.
(function (BRC) {
  "use strict";

  const MARKS = /\p{M}/gu;
  const ASCII = /^[\x00-\x7F]*$/;

  // Lowercase and strip diacritics while preserving UTF-16 length, so match
  // offsets in the folded string are valid offsets in the original.
  function fold(s) {
    if (ASCII.test(s)) return s.toLowerCase();
    let out = "";
    for (const ch of s) {
      let f = ch.normalize("NFKD").replace(MARKS, "").toLowerCase();
      if (f.length !== ch.length) {
        f = ch.toLowerCase();
        if (f.length !== ch.length) f = ch;
      }
      out += f;
    }
    return out;
  }

  // "r/name" or "/r/name" on its own (Reddit autolinks these); not inside a URL or a word.
  const SUBREDDIT_MENTION = /(?<![\w/.])\/?r\/([A-Za-z0-9_]{2,21})(?![\w])/g;
  const LINK = new RegExp(`\\bhttps?:\\/\\/\\S+|\\bwww\\.\\S+|${SUBREDDIT_MENTION.source}`, "i");
  const KNOWN_FILTERS = new Set(["from", "before", "after", "on", "has", "is", "in", "reaction", "day", "hour", "words"]);
  const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

  // Parses a date prefix ("2024", "2024-06", "2024-06-15") into a local-time
  // range [start, end) in epoch ms. Returns null when unparseable.
  function parseDateRange(v) {
    const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(v);
    if (!m) return null;
    const y = +m[1];
    const mo = m[2] ? +m[2] - 1 : null;
    const d = m[3] ? +m[3] : null;
    if (mo === null) return [new Date(y, 0, 1).getTime(), new Date(y + 1, 0, 1).getTime()];
    if (d === null) return [new Date(y, mo, 1).getTime(), new Date(y, mo + 1, 1).getTime()];
    return [new Date(y, mo, d).getTime(), new Date(y, mo, d + 1).getTime()];
  }

  /**
   * Query syntax:
   *   word            message contains "word" (substring, case/accent-insensitive)
   *   "word"          whole word only ("cat" misses "category"); "two words" is an exact phrase
   *   -word           exclude
   *   from:name       sender display name / username / id contains "name"
   *   before:2024-06  after:2024  on:2024-06-15
   *   has:link  has:image  has:media  has:reaction  is:thread
   *   day:fri  hour:14  words:2-3   weekday and hour (local time) sent; length in words (N, N-M or N+)
   *   reaction:joy    messages carrying that reaction (snoomoji name, or its key)
   *   in:here         restrict to the current chat (same as the scope toggle)
   * Unknown "x:y" tokens are treated as plain text.
   */
  function parseQuery(input) {
    const q = {
      include: [], exclude: [], from: [], notFrom: [],
      after: null, before: null, has: new Set(), notHas: new Set(),
      isThread: null, inHere: false, errors: [], whole: new Set(), reactions: [], notReactions: [], days: null, hours: null, words: null,
    };
    const re = /(-?)(?:([a-z]+):)?(?:"([^"]*)"?|(\S+))/gi;
    let m;
    while ((m = re.exec(input))) {
      const neg = m[1] === "-";
      const key = m[2] ? m[2].toLowerCase() : null;
      const raw = m[3] !== undefined ? m[3] : m[4];
      if (raw === undefined || raw === "") {
        if (key && !KNOWN_FILTERS.has(key)) q[neg ? "exclude" : "include"].push(fold(key + ":"));
        continue;
      }
      if (key && KNOWN_FILTERS.has(key)) {
        const v = raw.toLowerCase();
        if (key === "from") q[neg ? "notFrom" : "from"].push(fold(raw));
        else if (key === "has") q[neg ? "notHas" : "has"].add(v);
        else if (key === "day" && !neg) {
          const d = DAYS.indexOf(v.slice(0, 3));
          if (d < 0) q.errors.push(`Unknown day "${raw}" (use mon, tue, … sun)`); else (q.days = q.days || new Set()).add(d);
        } else if (key === "hour" && !neg) {
          if (!/^\d{1,2}$/.test(v) || +v > 23) q.errors.push(`Unknown hour "${raw}" (use 0–23)`); else (q.hours = q.hours || new Set()).add(+v);
        } else if (key === "words" && !neg) {
          const w = /^(\d+)(?:(\+)|[-\u2013](\d+))?$/.exec(v);
          if (!w) q.errors.push(`Unknown length "${raw}" (use 5, 2-3 or 32+)`);
          else q.words = { min: +w[1], max: w[2] ? Infinity : w[3] ? +w[3] : +w[1] };
        } else if (key === "reaction") q[neg ? "notReactions" : "reactions"].push(v.trim().replace(/\s+/g, "_"));
        else if (key === "is" && v === "thread") q.isThread = !neg;
        else if (key === "in" && v === "here") q.inHere = true;
        else if (key === "before" || key === "after" || key === "on") {
          const r = parseDateRange(v);
          if (!r) q.errors.push(`Unrecognized date "${raw}" (use YYYY, YYYY-MM or YYYY-MM-DD)`);
          else if (key === "before") q.before = q.before === null ? r[0] : Math.min(q.before, r[0]);
          else if (key === "after") q.after = q.after === null ? r[1] : Math.max(q.after, r[1]);
          else {
            q.after = q.after === null ? r[0] : Math.max(q.after, r[0]);
            q.before = q.before === null ? r[1] : Math.min(q.before, r[1]);
          }
        } else q.errors.push(`Unknown filter value "${key}:${raw}"`);
        continue;
      }
      const text = fold(key ? `${key}:${raw}` : raw);
      if (m[3] !== undefined) q.whole.add(text);
      q[neg ? "exclude" : "include"].push(text);
    }
    return q;
  }

  function isEmptyQuery(q) {
    return !q.include.length && !q.exclude.length && !q.from.length && !q.notFrom.length &&
      q.after === null && q.before === null && !q.has.size && !q.notHas.size && q.isThread === null &&
      !q.reactions.length && !q.notReactions.length && !q.days && !q.hours && !q.words;
  }

  const HAS_KINDS = { photo: ["photo"], photos: ["photo"], gif: ["gif"], gifs: ["gif"], video: ["video"], videos: ["video"],
    sticker: ["sticker"], stickers: ["sticker"], file: ["file", "audio"], files: ["file", "audio"], audio: ["audio"],
    image: ["photo", "gif"], images: ["photo", "gif"], media: ["photo", "gif", "video", "audio", "file", "sticker"] };

  function hasFeature(doc, feature) {
    if (feature === "link" || feature === "links") return LINK.test(doc.body);
    if (feature === "reaction" || feature === "reactions") return !!(doc.reactions && doc.reactions.length);
    const kinds = HAS_KINDS[feature];
    return !!kinds && kinds.includes(BRC.mediaKind ? BRC.mediaKind(doc) : null);
  }

  // `reaction:joy` matches the snoomoji name; the raw key ("9ut7iedga7081.gif") works too.
  function hasReaction(doc, name) {
    if (!doc.reactions) return false;
    return doc.reactions.some((r) => {
      const info = BRC.snoomoji && BRC.snoomoji.get(r.key);
      return r.key.toLowerCase() === name || (info && info.name === name);
    });
  }

  // `from:me` / `-from:me` match the signed-in user (ctx.selfId); other names match the sender text.
  const fromMatches = (doc, f, ctx) => (f === "me" && ctx && ctx.selfId ? doc.sender === ctx.selfId : doc.senderFold.includes(f));

  const WORD_BEFORE = /[\p{L}\p{N}_]$/u;
  const WORD_AFTER = /^[\p{L}\p{N}_]/u;

  // indexOf, optionally requiring a non-word character (or string edge) on both sides.
  function indexOfTerm(s, t, whole, from) {
    let i = s.indexOf(t, from);
    if (!whole || !t) return i;
    while (i !== -1) {
      const end = i + t.length;
      if (!WORD_BEFORE.test(s.slice(Math.max(0, i - 2), i)) && !WORD_AFTER.test(s.slice(end, end + 2))) return i;
      i = s.indexOf(t, i + 1);
    }
    return -1;
  }

  // doc: { body, fold, senderFold, sender, ts, msgtype, media, threadRoot }
  function matches(doc, q, ctx) {
    if (q.after !== null && doc.ts < q.after) return false;
    if (q.before !== null && doc.ts >= q.before) return false;
    if (q.isThread !== null && !!doc.threadRoot !== q.isThread) return false;
    for (const t of q.include) if (indexOfTerm(doc.fold, t, q.whole.has(t), 0) === -1) return false;
    for (const t of q.exclude) if (indexOfTerm(doc.fold, t, q.whole.has(t), 0) !== -1) return false;
    for (const f of q.from) if (!fromMatches(doc, f, ctx)) return false;
    for (const f of q.notFrom) if (fromMatches(doc, f, ctx)) return false;
    if (q.days || q.hours) {
      const d = new Date(doc.ts);
      if (q.days && !q.days.has(d.getDay())) return false;
      if (q.hours && !q.hours.has(d.getHours())) return false;
    }
    if (q.words) {
      // Text messages only, as the Analytics length chart counts them.
      const n = BRC.analytics && !(BRC.mediaKind && BRC.mediaKind(doc)) ? BRC.analytics.wordCount(doc.body) : 0;
      if (n < q.words.min || n > q.words.max) return false;
    }
    for (const h of q.has) if (!hasFeature(doc, h)) return false;
    for (const h of q.notHas) if (hasFeature(doc, h)) return false;
    for (const r of q.reactions) if (!hasReaction(doc, r)) return false;
    for (const r of q.notReactions) if (hasReaction(doc, r)) return false;
    return true;
  }

  // Merged [start, end) ranges of included terms in the folded body.
  function highlightRanges(foldedBody, q) {
    const ranges = [];
    for (const t of q.include) {
      if (!t) continue;
      const whole = q.whole.has(t);
      let i = indexOfTerm(foldedBody, t, whole, 0);
      while (i !== -1) {
        ranges.push([i, i + t.length]);
        i = indexOfTerm(foldedBody, t, whole, i + t.length);
      }
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push(r);
    }
    return merged;
  }

  Object.assign(BRC, { fold, parseQuery, isEmptyQuery, matches, highlightRanges, parseDateRange, LINK, SUBREDDIT_MENTION });
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
