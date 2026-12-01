const test = require("node:test");
const assert = require("node:assert/strict");
const { BRC } = require("./helpers");

const doc = (body, extra = {}) => ({ body, fold: BRC.fold(body), senderFold: BRC.fold(extra.sender || "alice"), ts: extra.ts ?? Date.UTC(2024, 5, 15, 12), msgtype: extra.msgtype || "m.text", threadRoot: extra.threadRoot });

test("fold lowercases, strips accents, preserves length", () => {
  for (const s of ["Café CRÈME", "Ünïcödé", "emoji 🎉 Straße", "İstanbul"]) {
    assert.equal(BRC.fold(s).length, s.length, s);
  }
  assert.equal(BRC.fold("Café CRÈME"), "cafe creme");
});

test("terms are ANDed substrings; phrases and excludes", () => {
  const q = BRC.parseQuery('pizza "on friday" -pineapple');
  assert.deepEqual(q.include, ["pizza", "on friday"]);
  assert.deepEqual(q.exclude, ["pineapple"]);
  assert.ok(BRC.matches(doc("Pizza ON FRIDAY night?"), q));
  assert.ok(!BRC.matches(doc("pizza on friday with pineapple"), q));
  assert.ok(!BRC.matches(doc("pizza on saturday"), q));
});

test("quoted terms match whole words only", () => {
  const hit = (body, query) => BRC.matches(doc(body), BRC.parseQuery(query));
  assert.ok(!hit("category and concat", '"cat"'));
  assert.ok(hit("A Cat.", '"cat"') && hit("cat", '"cat"') && hit("the cat's toy", '"cat"') && hit("CAT!", '"cat"'));
  assert.ok(hit("category", "cat"));
  assert.ok(hit("Le café", '"cafe"'));
  assert.ok(!hit("son friday", '"on friday"') && hit("see you on friday!", '"on friday"'));
  assert.ok(hit("category", '-"cat"'));
  assert.ok(!hit("a cat", '-"cat"'));
  assert.ok(!hit("cat_x", '"cat"'));
  assert.deepEqual(BRC.highlightRanges("cat category cat", BRC.parseQuery('"cat"')), [[0, 3], [13, 16]]);
});

test("accent-insensitive matching", () => {
  assert.ok(BRC.matches(doc("Le café est fermé"), BRC.parseQuery("cafe FERME")));
});

test("from:, has:, is: filters", () => {
  assert.ok(BRC.matches(doc("hi", { sender: "Bob_Smith @t2_x:reddit.com" }), BRC.parseQuery("from:bob")));
  assert.ok(!BRC.matches(doc("hi", { sender: "alice" }), BRC.parseQuery("from:bob")));
  assert.ok(!BRC.matches(doc("hi", { sender: "bob" }), BRC.parseQuery("-from:bob")));
  assert.ok(BRC.matches(doc("see https://example.com/x"), BRC.parseQuery("has:link")));
  assert.ok(!BRC.matches(doc("no link"), BRC.parseQuery("has:link")));
  assert.ok(BRC.matches(doc("pic.png", { msgtype: "m.image" }), BRC.parseQuery("has:image")));
  assert.ok(BRC.matches(doc("reply", { threadRoot: "$r" }), BRC.parseQuery("is:thread")));
  assert.ok(!BRC.matches(doc("reply", { threadRoot: "$r" }), BRC.parseQuery("-is:thread")));
});

test("date filters use local calendar ranges", () => {
  const ts = new Date(2024, 5, 15, 12).getTime();
  const d = doc("x", { ts });
  assert.ok(BRC.matches(d, BRC.parseQuery("after:2024-05")));
  assert.ok(!BRC.matches(d, BRC.parseQuery("after:2024-06")));
  assert.ok(BRC.matches(d, BRC.parseQuery("before:2024-07")));
  assert.ok(!BRC.matches(d, BRC.parseQuery("before:2024-06-15")));
  assert.ok(BRC.matches(d, BRC.parseQuery("on:2024-06-15")));
  assert.ok(!BRC.matches(d, BRC.parseQuery("on:2024-06-14")));
  assert.equal(BRC.parseQuery("after:yesterday").errors.length, 1);
});

test("unknown key:value is plain text; filters alone are a query", () => {
  assert.deepEqual(BRC.parseQuery("note:this").include, ["note:this"]);
  assert.ok(!BRC.isEmptyQuery(BRC.parseQuery("from:bob")));
  assert.ok(BRC.isEmptyQuery(BRC.parseQuery("   ")));
});

test("highlight ranges merge overlaps", () => {
  const q = BRC.parseQuery("ab abc");
  assert.deepEqual(BRC.highlightRanges("xabcx abx", q), [[1, 4], [6, 8]]);
});

test("reaction filters: has:reaction, reaction:<snoomoji name or key>", () => {
  const joy = BRC.snoomoji.ALL.find((s) => s.name === "laughing").key;
  const up = BRC.snoomoji.QUICK.find((s) => s.name === "upvote").key;
  const doc = (reactions) => ({ body: "x", fold: "x", senderFold: "a", sender: "@a:r", ts: 1, reactions });
  const ctx = {};
  const m = (text, d) => BRC.matches(d, BRC.parseQuery(text), ctx);
  assert.equal(BRC.isEmptyQuery(BRC.parseQuery("reaction:laughing")), false);
  assert.ok(m("has:reaction", doc([{ key: joy, count: 1 }])));
  assert.ok(!m("has:reaction", doc(undefined)));
  assert.ok(m("reaction:laughing", doc([{ key: up, count: 1 }, { key: joy, count: 2 }])));
  assert.ok(m(`reaction:${joy}`, doc([{ key: joy, count: 1 }])));
  assert.ok(!m("reaction:laughing", doc([{ key: up, count: 1 }])));
  assert.ok(!m("reaction:laughing", doc(undefined)));
  assert.ok(m("-reaction:laughing", doc([{ key: up, count: 1 }])));
  assert.ok(!m("-reaction:laughing", doc([{ key: joy, count: 1 }])));
  assert.ok(m('reaction:"heart eyes"', doc([{ key: BRC.snoomoji.ALL.find((s) => s.name === "heart_eyes").key, count: 1 }])));
});

test("subreddit and word queries from Analytics: quoted whole-word match", () => {
  const doc = (body) => ({ body, fold: BRC.fold(body), senderFold: "a", sender: "@a:r", ts: 1 });
  const q = BRC.parseQuery('"r/cats"');
  for (const [body, want] of [["see r/Cats", true], ["https://www.reddit.com/r/cats/comments/x", true], ["/r/cats!", true], ["r/catsandmore", false], ["dear/cats", false]])
    assert.equal(BRC.matches(doc(body), q, {}), want, body);
});

test("day:, hour: and words: filters", () => {
  const at = new Date(2024, 5, 14, 15, 30).getTime(); // a Friday, 3 pm local
  const d = (body, ts = at, extra = {}) => ({ ...doc(body, { ts }), ...extra });
  const m = (text, x) => BRC.matches(x, BRC.parseQuery(text), {});
  assert.ok(m("day:fri", d("hi")) && m("day:Friday", d("hi")) && !m("day:mon", d("hi")));
  assert.ok(m("day:mon day:fri", d("hi")));
  assert.ok(m("hour:15", d("hi")) && !m("hour:3", d("hi")));
  assert.ok(m("day:fri hour:15", d("hi")) && !m("day:fri hour:16", d("hi")));
  assert.ok(m("words:1", d("hi")) && !m("words:2", d("hi")));
  assert.ok(m("words:2-3", d("hello there")) && m("words:2–3", d("hello there")) && !m("words:2-3", d("one two three four")));
  assert.ok(m("words:4+", d("one two three four")) && !m("words:5+", d("one two three four")));
  assert.ok(!m("words:1", d("😀")), "emoji-only has no words");
  assert.equal(BRC.parseQuery("day:xyz hour:30 words:abc").errors.length, 3);
  assert.equal(BRC.isEmptyQuery(BRC.parseQuery("hour:3")), false);
});
