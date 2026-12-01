// Which live changes deserve a desktop notification. Pure, shared with the tests.
(function (BRC) {
  "use strict";

  const FRESH_MS = 2 * 60 * 1000; // older records are history or redeliveries, not news

  /**
   * @param changed  records from a live update
   * @param ctx      { selfId, isBlocked(userId), seen: Set<eventId> (updated), now }
   * @returns        records to announce, oldest first
   */
  function pickNotifiable(changed, ctx) {
    const now = ctx.now == null ? Date.now() : ctx.now;
    const out = [];
    for (const rec of changed) {
      if (!rec || rec.kind === "system") continue;
      if (ctx.seen.has(rec.eventId)) continue;
      ctx.seen.add(rec.eventId);
      if (rec.sender === ctx.selfId || ctx.isBlocked(rec.sender)) continue;
      if (!rec.ts || now - rec.ts > FRESH_MS) continue;
      out.push(rec);
    }
    return out.sort((a, b) => a.ts - b.ts);
  }

  // Notification text for one record; the message text only when `preview` is on.
  function describe(rec, { preview, sender, room }) {
    let body = "New message";
    if (preview && !rec.collapsed) {
      if (rec.media && rec.msgtype !== "m.text") body = rec.msgtype === "m.sticker" ? "Sticker" : rec.body && rec.body !== "Image" ? rec.body : "Sent media";
      else if (rec.body) body = rec.body.length > 140 ? `${rec.body.slice(0, 137)}…` : rec.body;
    }
    const title = sender && sender !== room ? `${sender} · ${room}` : room;
    return { title: rec.threadRoot ? `${title} (thread)` : title, body };
  }

  BRC.pickNotifiable = pickNotifiable;
  BRC.describeNotification = describe;
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
