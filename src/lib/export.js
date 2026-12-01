// Chat export as JSON or CSV. Pure functions over stored records, shared with the tests.
(function (BRC) {
  "use strict";

  // One plain object per message, oldest first: what both formats contain.
  // opts: { displayName(userId), isBlocked(userId), mediaUrl(mxc) }
  function exportRecords(messages, { displayName = (u) => u, isBlocked = () => false, mediaUrl = () => "" } = {}) {
    return messages
      .filter((m) => m && m.kind !== "system" && !m.deleted && !isBlocked(m.sender))
      .sort((a, b) => a.ts - b.ts || String(a.seqId).localeCompare(String(b.seqId)))
      .map((m) => {
        const media = BRC.mediaKind(m);
        const links = BRC.findLinks(m.body);
        const out = {
          id: m.eventId,
          time: new Date(m.ts).toISOString(),
          sender: m.sender,
          senderName: displayName(m.sender),
          type: media === "audio" ? "file" : media || "text",
          text: media ? (m.body && m.body !== "Image" ? m.body : "") : m.body,
        };
        if (m.threadRoot) out.threadRoot = m.threadRoot;
        if (m.thread) out.threadReplies = m.thread.count;
        if (m.media && m.media.mxc) out.mediaUrl = mediaUrl(m.media.mxc);
        if (m.media && m.media.mimetype) out.mimetype = m.media.mimetype;
        if (links.length) out.links = links.map((l) => l.url);
        const subs = links.filter((l) => l.subreddit).map((l) => l.subreddit);
        if (subs.length) out.subreddits = [...new Set(subs)];
        if (m.reactions) out.reactions = Object.fromEntries(m.reactions.map((r) => [(BRC.snoomoji.get(r.key) || {}).name || r.key, r.count]));
        if (m.collapsed) out.flaggedByReddit = true;
        return out;
      });
  }

  function toJSON(meta, records) {
    return JSON.stringify({ ...meta, messageCount: records.length, messages: records }, null, 2);
  }

  const COLUMNS = ["time", "sender", "senderName", "type", "text", "threadRoot", "threadReplies", "mediaUrl", "links", "subreddits", "reactions", "id"];

  // RFC 4180 quoting. Cells that a spreadsheet would run as a formula (=, +, -, @, tab, CR at
  // the start) get a leading apostrophe, since chat text comes from other people.
  function csvCell(v) {
    if (v == null) return "";
    let s = Array.isArray(v) ? v.join(" ") : typeof v === "object" ? Object.entries(v).map(([k, n]) => `${k}:${n}`).join(" ") : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // With a BOM so spreadsheet apps read it as UTF-8.
  function toCSV(records) {
    const lines = [COLUMNS.join(",")];
    for (const r of records) lines.push(COLUMNS.map((c) => csvCell(r[c])).join(","));
    return "﻿" + lines.join("\r\n") + "\r\n";
  }

  // "scrollback_<chat>_<yyyy-mm-dd>.<ext>", safe on every OS.
  function fileName(label, ext, now = new Date()) {
    const safe = String(label || "chat").normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "chat";
    const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    return `scrollback_${safe}_${d}.${ext}`;
  }

  BRC.exporter = { exportRecords, toJSON, toCSV, csvCell, fileName, COLUMNS };
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
