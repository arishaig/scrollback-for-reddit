const test = require("node:test");
const assert = require("node:assert/strict");
const { BRC } = require("./helpers");

const E = BRC.exporter;
const ME = "@t2_me:reddit.com", BOB = "@t2_bob:reddit.com";
const t = (min) => Date.UTC(2024, 0, 1, 12, min);
const msgs = [
  { eventId: "$2", ts: t(2), sender: BOB, body: "Image", msgtype: "m.image", media: { mxc: "mxc://reddit.com/abc", mimetype: "image/gif" }, reactions: [{ key: "foyijyyga7081.gif", count: 2 }] },
  { eventId: "$1", ts: t(1), sender: ME, body: 'hi, "all"\nsee r/rust and https://example.com', msgtype: "m.text", thread: { count: 3 } },
  { eventId: "$3", ts: t(3), sender: BOB, body: "=HYPERLINK(\"x\")", msgtype: "m.text", threadRoot: "$1" },
  { eventId: "$4", ts: t(4), sender: BOB, body: "gone", msgtype: "m.text", deleted: true },
  { eventId: "$5", ts: t(5), sender: "@t2_blocked:reddit.com", body: "hidden", msgtype: "m.text" },
  { eventId: "$6", ts: t(6), sender: ME, kind: "system", body: "" },
];
const recs = E.exportRecords(msgs, { displayName: (u) => (u === ME ? "me" : "bob"), isBlocked: (u) => u.includes("blocked"), mediaUrl: (m) => `https://media/${m.slice(6)}` });

test("records: oldest first; deleted, blocked and system rows left out", () => {
  assert.deepEqual(recs.map((r) => r.id), ["$1", "$2", "$3"]);
  assert.deepEqual(recs[0], { id: "$1", time: "2024-01-01T12:01:00.000Z", sender: ME, senderName: "me", type: "text", text: 'hi, "all"\nsee r/rust and https://example.com',
    threadReplies: 3, links: ["https://www.reddit.com/r/rust/", "https://example.com/"], subreddits: ["rust"] });
  assert.deepEqual([recs[1].type, recs[1].text, recs[1].mediaUrl, recs[1].mimetype, recs[1].reactions], ["gif", "", "https://media/reddit.com/abc", "image/gif", { upvote: 2 }]);
  assert.equal(recs[2].threadRoot, "$1");
});

test("JSON carries the metadata and the messages", () => {
  const j = JSON.parse(E.toJSON({ chat: { id: "!r" }, completeHistory: true }, recs));
  assert.equal(j.messageCount, 3);
  assert.equal(j.chat.id, "!r");
  assert.equal(j.messages[2].id, "$3");
});

test("CSV: BOM, header, RFC 4180 quoting, formula cells neutralised", () => {
  const csv = E.toCSV(recs);
  assert.ok(csv.startsWith("﻿time,sender,senderName,type,text,"));
  const lines = csv.slice(1).split("\r\n");
  assert.equal(lines[0], E.COLUMNS.join(","));
  assert.ok(csv.includes('"hi, ""all""\nsee r/rust and https://example.com"'));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(csv.includes("upvote:2"));
  assert.equal(E.csvCell("-5 points"), "'-5 points");
  assert.equal(E.csvCell(null), "");
});

test("file names are safe and dated", () => {
  assert.equal(E.fileName("Hiking / Café crew!", "csv", new Date(2024, 4, 9)), "scrollback_Hiking-Cafe-crew_2024-05-09.csv");
  assert.equal(E.fileName("", "json", new Date(2024, 0, 1)), "scrollback_chat_2024-01-01.json");
});
