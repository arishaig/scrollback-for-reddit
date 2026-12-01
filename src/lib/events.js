// Turns raw Reddit/Matrix events into index records. See docs/FINDINGS.md for
// the seq_id format and event shapes.
(function (BRC) {
  "use strict";

  // Reddit seq_id: main timeline "<n>", scoped "<letter><n>", thread "<parent>.<n>".
  // Returns { mainSeq } only for main-timeline ids.
  function parseSeqId(seqId) {
    if (typeof seqId === "number" && Number.isFinite(seqId)) return { mainSeq: seqId, scoped: false };
    if (typeof seqId !== "string" || !seqId) return { mainSeq: undefined, scoped: false };
    if (/^\d+$/.test(seqId)) return { mainSeq: Number(seqId), scoped: false };
    return { mainSeq: undefined, scoped: true };
  }

  function isRedacted(ev) {
    const u = ev.unsigned || {};
    return !!u.redacted_because || !ev.content || Object.keys(ev.content).length === 0;
  }

  const MESSAGE_TYPES = new Set(["m.room.message", "m.sticker"]);

  // Media details for image/video/sticker/file messages (mxc URIs, never fetched here).
  function mediaInfo(c, type) {
    if (typeof c.url !== "string" || !c.url.startsWith("mxc://")) return undefined;
    const info = c.info || {};
    const media = { mxc: c.url };
    if (typeof info.mimetype === "string") media.mimetype = info.mimetype;
    if (Number.isFinite(info.w) && Number.isFinite(info.h)) { media.w = info.w; media.h = info.h; }
    if (c["com.reddit.nsfw_image"] === true) media.nsfw = true;
    if (typeof c["com.reddit.blurred_url"] === "string") media.blurMxc = c["com.reddit.blurred_url"];
    if (type === "m.sticker") media.sticker = true;
    if (typeof info.thumbnail_url === "string" && info.thumbnail_url.startsWith("mxc://")) media.thumbMxc = info.thumbnail_url;
    return media;
  }

  // Server-aggregated reactions: [{key, count, mine?: reactionEventId}].
  function reactionsOf(ev) {
    const list = ev.unsigned && ev.unsigned["m.relations"] && ev.unsigned["m.relations"]["m.annotation"];
    if (!Array.isArray(list)) return undefined;
    const out = [];
    for (const a of list) {
      if (!a || typeof a.key !== "string" || !(a.count > 0)) continue;
      const r = { key: a.key, count: a.count };
      if (typeof a.current_user_annotation_event_id === "string") r.mine = a.current_user_annotation_event_id;
      out.push(r);
    }
    return out.length ? out : undefined;
  }

  // Thread summary on a root: {count, latestTs}.
  function threadOf(ev) {
    const t = ev.unsigned && ev.unsigned["m.relations"] && ev.unsigned["m.relations"]["m.thread"];
    if (!t || !(t.count > 0)) return undefined;
    const latest = t.latest_event && t.latest_event.origin_server_ts;
    return { count: t.count, latestTs: typeof latest === "number" ? latest : undefined };
  }

  // Returns a record, or null if the event is not an indexable message.
  function normalizeEvent(ev, roomIdHint) {
    if (!ev || !MESSAGE_TYPES.has(ev.type) || !ev.event_id) return null;
    if (isRedacted(ev)) return null;
    const c = ev.content;
    if (typeof c.body !== "string") return null;
    const roomId = ev.room_id || roomIdHint;
    if (!roomId) return null;
    const rel = c["m.relates_to"];
    const threadRoot = rel && rel.rel_type === "m.thread" && typeof rel.event_id === "string" ? rel.event_id : undefined;
    const { mainSeq } = parseSeqId(ev.seq_id);
    const rec = {
      eventId: ev.event_id,
      roomId,
      sender: ev.sender || "",
      ts: typeof ev.origin_server_ts === "number" ? ev.origin_server_ts : 0,
      body: c.body,
      msgtype: ev.type === "m.sticker" ? "m.sticker" : typeof c.msgtype === "string" ? c.msgtype : "m.text",
      seqId: ev.seq_id === undefined ? undefined : String(ev.seq_id),
    };
    if (threadRoot) rec.threadRoot = threadRoot;
    else if (mainSeq !== undefined) rec.mainSeq = mainSeq;
    const media = mediaInfo(c, ev.type);
    if (media) rec.media = media;
    const reactions = reactionsOf(ev);
    if (reactions) rec.reactions = reactions;
    const thread = threadOf(ev);
    if (thread) rec.thread = thread;
    // Reddit collapses messages its classifier flags (unless approved); see FINDINGS.
    const toxic = ev.unsigned && ev.unsigned["m.relations"] && ev.unsigned["m.relations"]["com.reddit.potentially_toxic"];
    if (toxic && toxic.collapse) rec.collapsed = true;
    return rec;
  }

  // Users whose content moderators removed (com.reddit.hide_user_content), as Reddit computes it:
  // timeline events {remove, target_user_id} and m.room.member relations {remove}.
  function hiddenUserIds(events) {
    const ids = new Set();
    for (const ev of events || []) {
      if (!ev) continue;
      if (ev.type === "com.reddit.hide_user_content" && ev.content && ev.content.remove && ev.content.target_user_id) ids.add(ev.content.target_user_id);
      if (ev.type === "m.room.member" && ev.state_key) {
        const rel = ev.unsigned && ev.unsigned["m.relations"] && ev.unsigned["m.relations"]["com.reddit.hide_user_content"];
        if (rel && rel.remove) ids.add(ev.state_key);
      }
    }
    return ids;
  }

  // Timeline system events Reddit shows (see FINDINGS, "event visibility"): membership and
  // renames in group chats, and the persistent-messaging toggle.
  const SYSTEM_TYPES = new Set(["m.room.member", "m.room.name", "com.reddit.persistent_messaging_settings"]);

  function normalizeSystemEvent(ev, roomIdHint) {
    if (!ev || !SYSTEM_TYPES.has(ev.type) || !ev.event_id || !ev.content) return null;
    const { mainSeq } = parseSeqId(ev.seq_id);
    if (mainSeq === undefined) return null;
    const rec = {
      eventId: ev.event_id, roomId: ev.room_id || roomIdHint, sender: ev.sender || "", kind: "system", type: ev.type,
      ts: typeof ev.origin_server_ts === "number" ? ev.origin_server_ts : 0, mainSeq, body: "",
    };
    if (ev.type === "m.room.member") {
      rec.stateKey = ev.state_key || "";
      rec.membership = ev.content.membership;
      const prev = (ev.unsigned && ev.unsigned.prev_content) || {};
      rec.prevMembership = prev.membership;
      rec.displayname = ev.content.displayname;
    } else if (ev.type === "m.room.name") {
      rec.name = typeof ev.content.name === "string" ? ev.content.name : "";
    } else {
      rec.persistent = !!(ev.content.enabled ?? ev.content.persistent ?? ev.content.is_enabled);
    }
    return rec;
  }

  // Reddit's isEventVisible rules for system events, by chat type ("direct" | "group" | "channel"…).
  function systemVisible(rec, chatType) {
    if (rec.type === "com.reddit.persistent_messaging_settings") return true;
    if (chatType === "direct" || chatType === "channel") return false;
    if (rec.type === "m.room.name") return true;
    if (rec.membership === "leave" && rec.prevMembership === "invite") return false; // declined invite
    if (rec.membership === "leave" && rec.sender !== rec.stateKey) return false;     // removed by someone else
    return ["join", "leave", "invite", "ban"].includes(rec.membership) && !(rec.membership === "join" && rec.prevMembership === "join");
  }

  function chatTypeOf(events) {
    for (const ev of events || []) if (ev && ev.type === "com.reddit.chat.type" && ev.content && typeof ev.content.type === "string") return ev.content.type;
    return undefined;
  }

  // What kind of media a record is. Reddit sends GIPHY GIFs exactly like uploaded images
  // (msgtype m.image, body "Image", info from the file) with no GIPHY marker, so GIFs are told
  // apart by mimetype: "gif" = image/gif (GIPHY, or a rare uploaded .gif); "photo" = any other image.
  function mediaKind(rec) {
    if (!rec || rec.kind === "system") return null;
    const mime = (rec.media && rec.media.mimetype) || "";
    switch (rec.msgtype) {
      case "m.sticker": return "sticker";
      case "m.image": return mime === "image/gif" ? "gif" : "photo";
      case "m.video": return "video";
      case "m.audio": return "audio";
      case "m.file": return /^image\//.test(mime) ? (mime === "image/gif" ? "gif" : "photo") : /^video\//.test(mime) ? "video" : "file";
      case "m.text": case "m.notice": case "m.emote": case undefined: return null;
      default: return "file";
    }
  }

  // Cheap change signature for a raw stored event (detects in-place redeliveries).
  // A short fingerprint (two 32-bit hashes + length) of what can change in place. The live tail
  // keeps one per event of the room for as long as it runs; the full JSON strings took tens of MB
  // in a chat with months of history.
  function eventSignature(ev) {
    if (!ev) return "";
    const u = ev.unsigned || {};
    const str = JSON.stringify([ev.type, ev.content, u["m.relations"], u.redacted_because ? 1 : 0]);
    let a = 0x811c9dc5, b = 5381;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619);
      b = (Math.imul(b, 33) + c) | 0;
    }
    return `${str.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
  }

  // Event ids that this batch says must be removed from the index.
  function redactedIds(events) {
    const ids = [];
    for (const ev of events) {
      if (!ev) continue;
      if (ev.type === "m.room.redaction") {
        const target = ev.redacts || (ev.content && ev.content.redacts);
        if (target) ids.push(target);
      } else if (MESSAGE_TYPES.has(ev.type) && ev.event_id && isRedacted(ev)) {
        ids.push(ev.event_id);
      }
    }
    return ids;
  }

  // Display names from m.room.member state (with Reddit's profile relation).
  function memberNames(stateEvents) {
    const out = [];
    for (const ev of stateEvents || []) {
      if (!ev || ev.type !== "m.room.member" || !ev.state_key) continue;
      const profile = ev.unsigned && ev.unsigned["m.relations"] && ev.unsigned["m.relations"]["com.reddit.profile"];
      const username = profile && typeof profile.username === "string" ? profile.username : undefined;
      const name = (ev.content && typeof ev.content.displayname === "string" && ev.content.displayname) || username;
      // Profile picture: the snoovatar if set, else the profile icon (both https URLs on Reddit's CDN).
      const pic = profile && [profile.snoovatar_url, profile.icon_url].find((u) => typeof u === "string" && /^https:\/\//.test(u));
      if (name) out.push({ userId: ev.state_key, name, username, ...(pic ? { avatar: pic } : {}) });
    }
    return out;
  }

  function roomName(stateEvents) {
    for (const ev of stateEvents || []) {
      if (ev && ev.type === "m.room.name" && ev.content && typeof ev.content.name === "string" && ev.content.name) {
        return ev.content.name;
      }
    }
    return undefined;
  }

  Object.assign(BRC, { parseSeqId, mediaKind, normalizeEvent, normalizeSystemEvent, systemVisible, chatTypeOf, redactedIds, memberNames, roomName, eventSignature, hiddenUserIds });
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
