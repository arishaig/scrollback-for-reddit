const test = require("node:test");
const assert = require("node:assert/strict");
const { SB } = require("./helpers");

const doc = (body, extra = {}) => ({ body, fold: SB.fold(body), senderFold: SB.fold(extra.sender || "alice"), ts: extra.ts ?? Date.UTC(2024, 5, 15, 12), msgtype: extra.msgtype || "m.text", threadRoot: extra.threadRoot });

test("fold lowercases, strips accents, preserves length", () => {
  for (const s of ["Café CRÈME", "Ünïcödé", "emoji 🎉 Straße", "İstanbul"]) {
    assert.equal(SB.fold(s).length, s.length, s);
  }
  assert.equal(SB.fold("Café CRÈME"), "cafe creme");
});

test("terms are ANDed substrings; phrases and excludes", () => {
  const q = SB.parseQuery('pizza "on friday" -pineapple');
  assert.deepEqual(q.include, ["pizza", "on friday"]);
  assert.deepEqual(q.exclude, ["pineapple"]);
  assert.ok(SB.matches(doc("Pizza ON FRIDAY night?"), q));
  assert.ok(!SB.matches(doc("pizza on friday with pineapple"), q));
  assert.ok(!SB.matches(doc("pizza on saturday"), q));
});

test("quoted terms match whole words only", () => {
  const hit = (body, query) => SB.matches(doc(body), SB.parseQuery(query));
  assert.ok(!hit("category and concat", '"cat"'));
  assert.ok(hit("A Cat.", '"cat"') && hit("cat", '"cat"') && hit("the cat's toy", '"cat"') && hit("CAT!", '"cat"'));
  assert.ok(hit("category", "cat"));
  assert.ok(hit("Le café", '"cafe"'));
  assert.ok(!hit("son friday", '"on friday"') && hit("see you on friday!", '"on friday"'));
  assert.ok(hit("category", '-"cat"'));
  assert.ok(!hit("a cat", '-"cat"'));
  assert.ok(!hit("cat_x", '"cat"'));
  assert.deepEqual(SB.highlightRanges("cat category cat", SB.parseQuery('"cat"')), [[0, 3], [13, 16]]);
});

test("accent-insensitive matching", () => {
  assert.ok(SB.matches(doc("Le café est fermé"), SB.parseQuery("cafe FERME")));
});

test("from:, has:, is: filters", () => {
  assert.ok(SB.matches(doc("hi", { sender: "Bob_Smith @t2_x:reddit.com" }), SB.parseQuery("from:bob")));
  assert.ok(!SB.matches(doc("hi", { sender: "alice" }), SB.parseQuery("from:bob")));
  assert.ok(!SB.matches(doc("hi", { sender: "bob" }), SB.parseQuery("-from:bob")));
  assert.ok(SB.matches(doc("see https://example.com/x"), SB.parseQuery("has:link")));
  assert.ok(!SB.matches(doc("no link"), SB.parseQuery("has:link")));
  assert.ok(SB.matches(doc("pic.png", { msgtype: "m.image" }), SB.parseQuery("has:image")));
  assert.ok(SB.matches(doc("reply", { threadRoot: "$r" }), SB.parseQuery("is:thread")));
  assert.ok(!SB.matches(doc("reply", { threadRoot: "$r" }), SB.parseQuery("-is:thread")));
});

test("date filters use local calendar ranges", () => {
  const ts = new Date(2024, 5, 15, 12).getTime();
  const d = doc("x", { ts });
  assert.ok(SB.matches(d, SB.parseQuery("after:2024-05")));
  assert.ok(!SB.matches(d, SB.parseQuery("after:2024-06")));
  assert.ok(SB.matches(d, SB.parseQuery("before:2024-07")));
  assert.ok(!SB.matches(d, SB.parseQuery("before:2024-06-15")));
  assert.ok(SB.matches(d, SB.parseQuery("on:2024-06-15")));
  assert.ok(!SB.matches(d, SB.parseQuery("on:2024-06-14")));
  assert.equal(SB.parseQuery("after:yesterday").errors.length, 1);
});

test("unknown key:value is plain text; filters alone are a query", () => {
  assert.deepEqual(SB.parseQuery("note:this").include, ["note:this"]);
  assert.ok(!SB.isEmptyQuery(SB.parseQuery("from:bob")));
  assert.ok(SB.isEmptyQuery(SB.parseQuery("   ")));
});

test("highlight ranges merge overlaps", () => {
  const q = SB.parseQuery("ab abc");
  assert.deepEqual(SB.highlightRanges("xabcx abx", q), [[1, 4], [6, 8]]);
});

test("reaction filters: has:reaction, reaction:<snoomoji name or key>", () => {
  const joy = SB.snoomoji.ALL.find((s) => s.name === "laughing").key;
  const up = SB.snoomoji.QUICK.find((s) => s.name === "upvote").key;
  const doc = (reactions) => ({ body: "x", fold: "x", senderFold: "a", sender: "@a:r", ts: 1, reactions });
  const ctx = {};
  const m = (text, d) => SB.matches(d, SB.parseQuery(text), ctx);
  assert.equal(SB.isEmptyQuery(SB.parseQuery("reaction:laughing")), false);
  assert.ok(m("has:reaction", doc([{ key: joy, count: 1 }])));
  assert.ok(!m("has:reaction", doc(undefined)));
  assert.ok(m("reaction:laughing", doc([{ key: up, count: 1 }, { key: joy, count: 2 }])));
  assert.ok(m(`reaction:${joy}`, doc([{ key: joy, count: 1 }])));
  assert.ok(!m("reaction:laughing", doc([{ key: up, count: 1 }])));
  assert.ok(!m("reaction:laughing", doc(undefined)));
  assert.ok(m("-reaction:laughing", doc([{ key: up, count: 1 }])));
  assert.ok(!m("-reaction:laughing", doc([{ key: joy, count: 1 }])));
  assert.ok(m('reaction:"heart eyes"', doc([{ key: SB.snoomoji.ALL.find((s) => s.name === "heart_eyes").key, count: 1 }])));
});

test("subreddit and word queries from Analytics: quoted whole-word match", () => {
  const doc = (body) => ({ body, fold: SB.fold(body), senderFold: "a", sender: "@a:r", ts: 1 });
  const q = SB.parseQuery('"r/cats"');
  for (const [body, want] of [["see r/Cats", true], ["https://www.reddit.com/r/cats/comments/x", true], ["/r/cats!", true], ["r/catsandmore", false], ["dear/cats", false]])
    assert.equal(SB.matches(doc(body), q, {}), want, body);
});

test("day:, hour: and words: filters", () => {
  const at = new Date(2024, 5, 14, 15, 30).getTime(); // a Friday, 3 pm local
  const d = (body, ts = at, extra = {}) => ({ ...doc(body, { ts }), ...extra });
  const m = (text, x) => SB.matches(x, SB.parseQuery(text), {});
  assert.ok(m("day:fri", d("hi")) && m("day:Friday", d("hi")) && !m("day:mon", d("hi")));
  assert.ok(m("day:mon day:fri", d("hi")));
  assert.ok(m("hour:15", d("hi")) && !m("hour:3", d("hi")));
  assert.ok(m("day:fri hour:15", d("hi")) && !m("day:fri hour:16", d("hi")));
  assert.ok(m("words:1", d("hi")) && !m("words:2", d("hi")));
  assert.ok(m("words:2-3", d("hello there")) && m("words:2–3", d("hello there")) && !m("words:2-3", d("one two three four")));
  assert.ok(m("words:4+", d("one two three four")) && !m("words:5+", d("one two three four")));
  assert.ok(!m("words:1", d("😀")), "emoji-only has no words");
  assert.equal(SB.parseQuery("day:xyz hour:30 words:abc").errors.length, 3);
  assert.equal(SB.isEmptyQuery(SB.parseQuery("hour:3")), false);
});
