const test = require("node:test");
const assert = require("node:assert/strict");
const { BRC } = require("./helpers");

const A = BRC.analytics;
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
const ME = "@t2_me:reddit.com", BOB = "@t2_bob:reddit.com";
const rec = (ts, sender, extra = {}) => ({ eventId: `$${ts}${sender}`, ts, sender, body: "hi", msgtype: "m.text", ...extra });

const items = [
  rec(at(2024, 1, 1, 9), ME),                                                                  // Monday
  rec(at(2024, 1, 1, 20), BOB, { body: "look https://a.org and https://b.org" }),
  rec(at(2024, 1, 3), BOB, { msgtype: "m.image", body: "Image", media: { mxc: "mxc://x/1", mimetype: "image/gif" } }),
  rec(at(2024, 1, 3), ME, { msgtype: "m.image", body: "cat.png", media: { mxc: "mxc://x/2", mimetype: "image/png" } }),
  rec(at(2024, 1, 8), ME, { msgtype: "m.sticker", body: "s", media: { mxc: "mxc://x/3" }, reactions: [{ key: "a.gif", count: 2 }, { key: "b.gif", count: 1 }] }),
  rec(at(2024, 1, 9), BOB, { msgtype: "m.audio", body: "voice.ogg", reactions: [{ key: "a.gif", count: 1 }] }),
  { kind: "system", ts: at(2024, 1, 2), sender: ME, body: "" },
  rec(at(2024, 1, 2), BOB, { deleted: true }),
];
const rows = A.prepare(items);

test("prepare: kinds, links, reactions; skips system and deleted rows", () => {
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.map((r) => r.kind), ["message", "message", "gif", "photo", "sticker", "file"]);
  assert.deepEqual(rows.map((r) => r.links), [0, 2, 0, 0, 0, 0]);
  assert.equal(rows[4].reactions, 3);
  assert.equal(A.prepare(items, { isBlocked: (s) => s === BOB }).length, 3);
});

test("select: from, kinds (links count text messages that contain one), range", () => {
  assert.equal(A.select(rows, { from: "me", self: ME }).length, 3);
  assert.equal(A.select(rows, { from: "others", self: ME }).length, 3);
  assert.equal(A.select(rows, { from: BOB }).length, 3);
  assert.equal(A.select(rows, { kinds: new Set(["link"]) }).length, 1);
  assert.equal(A.select(rows, { kinds: new Set(["gif", "photo"]) }).length, 2);
  assert.equal(A.select(rows, { start: at(2024, 1, 3, 0), end: at(2024, 1, 9, 0) }).length, 3);
});

test("bucket starts: local day, Monday-first week, month", () => {
  const wed = at(2024, 1, 3, 15);
  assert.equal(A.bucketStart(wed, "day"), new Date(2024, 0, 3).getTime());
  assert.equal(A.bucketStart(wed, "week"), new Date(2024, 0, 1).getTime());
  assert.equal(A.bucketStart(at(2024, 1, 7, 23), "week"), new Date(2024, 0, 1).getTime()); // Sunday
  assert.equal(A.bucketStart(wed, "month"), new Date(2024, 0, 1).getTime());
  assert.equal(A.nextBucket(new Date(2024, 0, 31).getTime(), "month"), new Date(2024, 1, 1).getTime());
});

test("auto unit by span", () => {
  assert.equal(A.autoUnit(30 * 86400000), "day");
  assert.equal(A.autoUnit(200 * 86400000), "week");
  assert.equal(A.autoUnit(800 * 86400000), "month");
});

test("bucketize fills empty buckets and counts message + link separately", () => {
  const days = A.bucketize(rows, "day");
  assert.equal(days.length, 9); // Jan 1 .. Jan 9
  assert.deepEqual(days[0].counts, { message: 2, photo: 0, gif: 0, video: 0, sticker: 0, file: 0, link: 2 });
  assert.equal(days[0].total, 4);
  assert.equal(days[1].total, 0);
  const weeks = A.bucketize(rows, "week");
  assert.equal(weeks.length, 2);
  assert.equal(weeks[1].counts.sticker, 1);
  assert.equal(weeks[1].counts.file, 1);
  // Kinds filter applies to the counts too: "link" alone doesn't count the message itself.
  const links = A.bucketize(A.select(rows, { kinds: new Set(["link"]) }), "day", new Set(["link"]));
  assert.deepEqual([links[0].counts.message, links[0].counts.link], [0, 2]);
  assert.deepEqual(A.bucketize([], "day"), []);
});

test("per sender, most active first", () => {
  const s = A.perSender(rows);
  assert.deepEqual(s.map((x) => [x.sender, x.total]), [[BOB, 5], [ME, 3]]);
  assert.equal(s[0].counts.link, 2);
});

test("hour by weekday is local time, Monday first", () => {
  const m = A.hourByWeekday(rows);
  assert.equal(m[0][9], 1);  // Monday 09:00
  assert.equal(m[0][20], 1);
  assert.equal(m[2][12], 2); // Wednesday noon
  assert.equal(m.flat().reduce((a, b) => a + b, 0), rows.length);
});

test("reaction stats: by key and received per sender", () => {
  const r = A.reactionStats(rows);
  assert.deepEqual(r.byKey, [{ key: "a.gif", count: 3 }, { key: "b.gif", count: 1 }]);
  assert.deepEqual(r.received, [{ sender: ME, count: 3 }, { sender: BOB, count: 1 }]);
});

test("subreddit stats: grouped case-insensitively, links without a subreddit counted apart", () => {
  const its = [
    rec(at(2024, 2, 1), ME, { body: "https://www.reddit.com/r/AskReddit/comments/x and https://old.reddit.com/r/askreddit/" }),
    rec(at(2024, 2, 2), BOB, { body: "https://reddit.com/r/pics/s/abc https://redd.it/xyz https://example.com/r/fake" }),
    rec(at(2024, 2, 3), BOB, { body: "no links" }),
    rec(at(2024, 2, 4), ME, { body: "ask in r/AskReddit or /r/Pics" }),
  ];
  const s = A.subredditStats(A.prepare(its));
  assert.deepEqual(s.subs, [{ name: "AskReddit", count: 3 }, { name: "pics", count: 2 }]);
  assert.equal(s.noSubreddit, 1);
  assert.equal(s.total, 6);
  assert.equal(A.subredditStats(A.select(A.prepare(its), { from: BOB })).total, 2);
});

test("word stats: skip links, mentions, emoji codes and common words; layout has no overlaps", () => {
  const its = [
    rec(at(2024, 2, 1), ME, { body: "Pizza pizza PIZZA https://example.com/pizza u/someone :snoo_smile: the café" }),
    rec(at(2024, 2, 2), BOB, { body: "Café with r/pizza, it's the best pizza" }),
  ];
  const rows = A.prepare(its);
  const s = A.wordStats(rows);
  assert.deepEqual(s.words.slice(0, 2), [{ word: "pizza", count: 4 }, { word: "café", count: 2 }]);
  assert.ok(!s.words.some((w) => ["the", "someone", "snoo_smile", "example"].includes(w.word)));
  assert.ok(A.wordStats(rows, { common: true }).words.some((w) => w.word === "the"));
  const placed = A.cloudLayout(A.wordStats(rows, { common: true }).words, 400, 240);
  assert.ok(placed.length > 3);
  for (const a of placed) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= 400 && a.y + a.h <= 240);
    for (const b of placed) if (a !== b) assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h);
  }
});

test("words: stretched spellings merge only when asked", () => {
  const msgs = ["yes yes", "Yeeees", "yesss", "cool cooool", "mmmmmm mmm", "Ooooohhhh oooohhhhh", "too soooo"].map((b, i) => rec(at(2024, 3, 1, 8) + i * 1000, ME, { body: b }));
  const rows = A.prepare(msgs);
  const count = (stats, w) => (stats.words.find((x) => x.word === w) || { count: 0 }).count;
  const plain = A.wordStats(rows, { common: true });
  assert.equal(count(plain, "yes"), 2);
  const m = A.wordStats(rows, { common: true, merge: true });
  assert.equal(count(m, "yes"), 4);        // yes ×2, Yeeees, yesss
  assert.equal(count(m, "cool"), 2);       // cool, cooool
  assert.equal(count(m, "mmm"), 2);        // no real word: capped at three letters
  assert.equal(count(m, "ooohhh"), 2);
  assert.equal(count(m, "yeeees"), 0);
  assert.equal(count(m, "too"), 1);
  const fixed = A.wordStats(A.prepare(["mm mmm mmmmmm", "ah aaaaahh aaaaaah ahhhhhhhh", "hm hmmm"].map((b, i) => rec(at(2024, 3, 2, 8) + i * 1000, ME, { body: b }))), { common: true, merge: true });
  assert.equal(count(fixed, "mmm"), 3);
  assert.equal(count(fixed, "ah"), 4);
  assert.equal(count(fixed, "hmmm"), 0);                                         // not a fixed form, 2-letter "hm" is skipped
  const custom = A.wordStats(A.prepare([rec(at(2024, 3, 2, 8), ME, { body: "hm hmmm" })]), { common: true, merge: true, forms: ["hmm"] });
  assert.equal(count(custom, "hmm"), 2);
  const laugh = A.wordStats(A.prepare(["haha hahahahaha ahaha hahah", "lol lolol lololol ololo", "hehe heheh", "mhm mhmhm hmhm mmhmm"].map((b, i) => rec(at(2024, 3, 3, 8) + i * 1000, ME, { body: b }))), { common: true, merge: true, forms: ["haha", "lol", "mhm", "hehe"] });
  assert.equal(count(laugh, "haha"), 4);
  assert.equal(count(laugh, "lol"), 4);
  assert.equal(count(laugh, "hehe"), 2);
  assert.equal(count(laugh, "mhm"), 4);                                          // mhm, mhmhm, hmhm, mmhmm
  assert.equal(count(A.wordStats(A.prepare([rec(at(2024, 3, 3, 8), ME, { body: "hahaha banana bababa" })]), { common: true, merge: true, forms: ["haha"] }), "bababa"), 1);
  assert.equal(count(A.wordStats(rows, { common: true }), "mmm"), 1);               // off: untouched, no short words
  assert.deepEqual(A.parseForms(null), A.DEFAULT_FORMS);
  assert.deepEqual(A.parseForms('["Hmm","hmm","x1","a"]'), ["hmm"]);
  assert.deepEqual(A.parseForms("[]"), []);
});

test("conversations: gap splits, starters, reply medians, runs by one person", () => {
  const H = 3600000, t0 = at(2024, 3, 1, 8);
  const msgs = [
    rec(t0, ME), rec(t0 + 60000, BOB), rec(t0 + 120000, BOB), rec(t0 + 420000, ME),      // ME starts; BOB replies in 1 min; ME replies in 5 min
    rec(t0 + 5 * H, BOB), rec(t0 + 5 * H + 600000, ME),                                    // 3h+ later: BOB starts; ME replies in 10 min
  ];
  const s = A.conversationStats(A.prepare(msgs));
  assert.equal(s.conversations, 2);
  const me = s.people.find((p) => p.sender === ME), bob = s.people.find((p) => p.sender === BOB);
  assert.deepEqual([me.started, bob.started], [1, 1]);
  assert.equal(me.replyMedian, (5 * 60000 + 10 * 60000) / 2);
  assert.equal(bob.replyMedian, 60000);
  assert.equal(bob.turn, 1.5);                       // runs: [BOB BOB], [BOB]
  assert.equal(s.medianMessages, 3);
  assert.equal(s.turns, 5);                          // ME | BOB BOB | ME  and  BOB | ME
  assert.equal(s.medianTurns, 2.5);
  assert.equal(bob.turns, 2);
  assert.deepEqual(A.conversationStats([]), { conversations: 0, medianMessages: null, medianTurns: null, turns: 0, medianDuration: null, people: [] });
  const t = A.turnRows(A.prepare(msgs));
  assert.deepEqual(t.map((r) => r.sender), [ME, BOB, ME, BOB, ME]);
});

test("length and emoji stats", () => {
  const r = A.prepare([
    rec(1, ME, { body: "ok" }), rec(2, ME, { body: "one two three four five six seven eight" }), rec(3, BOB, { body: "😀 :wave: hi 👍🏽 :wave: 10:30:45 👨‍👩‍👧" }),
  ]);
  const l = A.lengthStats(r);
  assert.equal(l.total, 3);
  assert.deepEqual(l.buckets.map((b) => b.count), [2, 0, 0, 1, 0, 0]);
  const e = A.emojiStats(r);
  assert.equal(e.total, 5);
  assert.deepEqual(e.top[0], { emoji: ":wave:", count: 2, custom: true });
  assert.ok(e.top.some((x) => x.emoji === "👍🏽") && e.top.some((x) => x.emoji === "👨‍👩‍👧"));
  assert.ok(!e.top.some((x) => x.emoji === ":30:"));
});
