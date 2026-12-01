const test = require("node:test");
const assert = require("node:assert/strict");
const { BRC } = require("./helpers");

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
const items = [
  { ts: at(2024, 1, 31, 9), body: "a", msgtype: "m.text" },
  { ts: at(2024, 1, 31, 20), body: "see https://example.com/x.", msgtype: "m.text" },
  { ts: at(2024, 2, 2), body: "cat.png", msgtype: "m.image" },
  { ts: at(2024, 3, 15), body: "two links http://a.org and (https://en.wikipedia.org/wiki/Foo_(bar))", msgtype: "m.text" },
];

test("day index: first message per day, per-day and per-month counts", () => {
  const d = BRC.dayIndex(items);
  assert.equal(d.first.get(20240131), 0);
  assert.equal(d.counts.get(20240131), 2);
  assert.equal(d.first.get(20240202), 2);
  assert.equal(d.counts.get(20240201), undefined);
  assert.deepEqual([...d.months], [[202401, 2], [202402, 1], [202403, 1]]);
});

test("day index extended with appended items equals a full rebuild", () => {
  for (let split = 0; split <= items.length; split++) {
    const d = BRC.extendDayIndex(BRC.dayIndex(items.slice(0, split)), items, split);
    const full = BRC.dayIndex(items);
    for (const k of ["first", "counts", "months"]) assert.deepEqual([...d[k]], [...full[k]], `${k} @${split}`);
  }
});

test("first index at or after a time", () => {
  assert.equal(BRC.firstIndexAtOrAfter(items, at(2024, 2, 1, 0)), 2);
  assert.equal(BRC.firstIndexAtOrAfter(items, 0), 0);
  assert.equal(BRC.firstIndexAtOrAfter(items, at(2030, 1, 1)), 4);
});

test("month grid is Monday-first with leading/trailing blanks", () => {
  const g = BRC.monthGrid(2024, 1); // February 2024 starts on a Thursday
  assert.deepEqual(g[0], [null, null, null, 1, 2, 3, 4]);
  assert.equal(g.flat().filter(Boolean).length, 29);
  assert.ok(g.every((w) => w.length === 7));
});

test("link extraction trims punctuation but keeps balanced parens", () => {
  assert.deepEqual(BRC.extractLinks(items[1].body).map((l) => l.url), ["https://example.com/x"]);
  assert.deepEqual(BRC.extractLinks(items[3].body).map((l) => [l.host, l.url]),
    [["a.org", "http://a.org/"], ["en.wikipedia.org", "https://en.wikipedia.org/wiki/Foo_(bar)"]]);
  assert.deepEqual(BRC.extractLinks("no links, www.example.com is not one"), []);
});

test("link extraction tells Reddit links apart and reads the subreddit", () => {
  const info = (body) => BRC.extractLinks(body).map((l) => [l.reddit, l.subreddit]);
  assert.deepEqual(info("https://www.reddit.com/r/AskReddit/comments/abc/title/"), [[true, "AskReddit"]]);
  assert.deepEqual(info("https://old.reddit.com/r/rust"), [[true, "rust"]]);
  assert.deepEqual(info("https://reddit.com/r/pics/s/AbCd123"), [[true, "pics"]]);
  assert.deepEqual(info("https://redd.it/abc123 https://i.redd.it/x.gif https://www.reddit.com/user/someone"), [[true, undefined], [true, undefined], [true, undefined]]);
  assert.deepEqual(info("https://www.reddit.com/r/a/ https://notreddit.com/r/pics https://reddit.com.evil.example/r/pics"), [[true, undefined], [false, undefined], [false, undefined]]);
});

test("bare r/name mentions are Reddit links (Reddit autolinks them), but not inside URLs or words", () => {
  const spans = (t) => BRC.findLinks(t).map((l) => [t.slice(l.s, l.e), l.subreddit, !!l.mention]);
  assert.deepEqual(spans("try r/rust or /r/AskReddit!"), [["r/rust", "rust", true], ["/r/AskReddit", "AskReddit", true]]);
  assert.deepEqual(spans("https://www.reddit.com/r/pics/comments/x and r/pics"), [["https://www.reddit.com/r/pics/comments/x", "pics", false], ["r/pics", "pics", true]]);
  assert.deepEqual(spans("for/r/foo bar.r/foo nor/foo r/a r/ x"), []);
  assert.equal(BRC.findLinks("r/rust")[0].url, "https://www.reddit.com/r/rust/");
  assert.ok(BRC.matches({ body: "see r/pics", fold: "see r/pics", senderFold: "" }, BRC.parseQuery("has:link")));
});

test("attachments: newest first, media and links", () => {
  const a = BRC.attachments(items);
  assert.deepEqual(a.map((x) => [x.index, x.kind]), [[3, "link"], [3, "link"], [2, "photo"], [1, "link"]]);
  assert.equal(BRC.mediaKind({ msgtype: "m.video" }), "video");
  assert.equal(BRC.mediaKind({ msgtype: "m.text" }), null);
});

test("media kinds: GIFs (incl. GIPHY) vs photos, videos, stickers, files", () => {
  const k = (msgtype, mimetype) => BRC.mediaKind({ msgtype, media: mimetype ? { mimetype } : undefined });
  assert.equal(k("m.image", "image/gif"), "gif");
  assert.equal(k("m.image", "image/jpeg"), "photo");
  assert.equal(k("m.image", "image/png"), "photo");
  assert.equal(k("m.video", "video/mp4"), "video");
  assert.equal(k("m.sticker", "image/png"), "sticker");
  assert.equal(k("m.file", "application/pdf"), "file");
  assert.equal(k("m.file", "image/webp"), "photo");
  assert.equal(k("m.text"), null);
  assert.equal(BRC.mediaKind({ kind: "system", msgtype: "m.image" }), null);
});

test("search: has:photo/gif/video and from:me", () => {
  const doc = (msgtype, mimetype, sender) => ({ body: "x", fold: "x", senderFold: BRC.fold(sender), sender, ts: 0, msgtype, media: mimetype && { mimetype } });
  const me = "@t2_me:reddit.com", them = "@t2_them:reddit.com";
  const ctx = { selfId: me };
  const photo = doc("m.image", "image/jpeg", them), gif = doc("m.image", "image/gif", them), mine = doc("m.image", "image/jpeg", me), vid = doc("m.video", "video/mp4", them);
  const q = (t) => BRC.parseQuery(t);
  assert.ok(BRC.matches(photo, q("has:photo -from:me"), ctx));
  assert.ok(!BRC.matches(gif, q("has:photo"), ctx));
  assert.ok(BRC.matches(gif, q("has:gif"), ctx));
  assert.ok(!BRC.matches(mine, q("has:photo -from:me"), ctx));
  assert.ok(BRC.matches(mine, q("from:me"), ctx));
  assert.ok(BRC.matches(vid, q("has:video"), ctx));
  assert.ok(BRC.matches(gif, q("has:image"), ctx) && BRC.matches(photo, q("has:image"), ctx));
});

test("icons: every icon the UI uses has an original fallback; no Reddit artwork is shipped", () => {
  const fs = require("fs"), path = require("path");
  const src = fs.readFileSync(path.join(__dirname, "../src/content/views/icons.js"), "utf8");
  const keysOf = (name) => [...src.slice(src.indexOf(name), src.indexOf("};", src.indexOf(name))).matchAll(/^\s*"?([a-z-]+)"?:/gm)].map((m) => m[1]);
  const fallback = new Set([...keysOf("const FALLBACK"), ...keysOf("const ORIGINAL_ONLY")]);
  const used = new Set();
  for (const f of ["overlay.js", "panel.js", "views/timeline-view.js", "views/media-view.js", "views/analytics-view.js"]) {
    const s = fs.readFileSync(path.join(__dirname, "../src/content", f), "utf8");
    for (const m of s.matchAll(/icon\("([a-z-]+)"/g)) used.add(m[1]);
    for (const m of s.matchAll(/btn\("([a-z-]+)", "/g)) used.add(m[1]);
    for (const m of s.matchAll(/icon\(m\.msgtype === "m\.video" \? "([a-z-]+)" : "([a-z-]+)"\)/g)) { used.add(m[1]); used.add(m[2]); }
  }
  for (const name of used) assert.ok(fallback.has(name) || name === "calendar", `no fallback for ${name}`);
  assert.ok(used.size >= 12);
  // Reddit's own icon paths (e.g. its search glyph) must not be in the shipped sources.
  for (const f of fs.readdirSync(path.join(__dirname, "../src"), { recursive: true }).filter((f) => f.endsWith(".js"))) {
    const s = fs.readFileSync(path.join(__dirname, "../src", f), "utf8");
    assert.ok(!s.includes("m18.736 17.464-3.483-3.483"), `Reddit artwork found in ${f}`);
  }
});

test("background: extracts named icons from bundle text; only redditstatic URLs", async () => {
  const { extractIcons, fetchIcons, ALLOWED_URL } = require("../src/background.js");
  const bundle = "x=e.Us(t`<path d=\"M1 1h2\"></path>`,`0 0 20 20`,`search`);y=e.Us(t`<path d=\"M9 9\"></path>`,`0 0 20 20`,`other`);z=e.Us(t`<path d=\"M5 5\"></path>`,`0 0 24 24`,`close`);";
  assert.deepEqual(extractIcons([bundle], ["search", "close", "missing"]), { search: '<path d="M1 1h2"></path>' });
  assert.ok(ALLOWED_URL.test("https://www.redditstatic.com/js/concat?chunks=a,b"));
  assert.ok(!ALLOWED_URL.test("https://evil.example/js/x.js"));
  assert.ok(!ALLOWED_URL.test("https://www.redditstatic.com.evil.example/x.js"));
  const seen = [];
  globalThis.fetch = async (u) => { seen.push(u); return { ok: true, text: async () => bundle }; };
  const out = await fetchIcons(["https://evil.example/a.js", "https://www.redditstatic.com/js/a.js"], ["search"]);
  assert.deepEqual(seen, ["https://www.redditstatic.com/js/a.js"]);
  assert.deepEqual(out, { search: '<path d="M1 1h2"></path>' });
});

test("compareTimeline: thread replies sit among main messages by time; ties keep main seq", () => {
  const list = [
    { eventId: "$c", ts: 300, mainSeq: 3 },
    { eventId: "$r", ts: 250, threadRoot: "$a" },
    { eventId: "$b", ts: 200, mainSeq: 2 },
    { eventId: "$a", ts: 100, mainSeq: 1 },
    { eventId: "$d", ts: 300, mainSeq: 4 },
  ].sort(BRC.compareTimeline);
  assert.deepEqual(list.map((m) => m.eventId), ["$a", "$b", "$r", "$c", "$d"]);
});
