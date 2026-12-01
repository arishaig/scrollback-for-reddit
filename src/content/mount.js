// Finds Reddit's room view inside its (open) shadow roots and reports where the
// native message list is. This is the only file that knows Reddit's tag names
// (see docs/FINDINGS.md, "Room view and live data"). If anything is missing,
// it reports `ok: false` and the overlay steps aside.
(function (BRC) {
  "use strict";

  function findRoomParts() {
    const app = document.querySelector("rs-app");
    const room = app && app.shadowRoot && app.shadowRoot.querySelector("rs-room");
    const sr = room && room.shadowRoot;
    if (!sr) return null;
    const timeline = sr.querySelector("rs-timeline");
    const thread = sr.querySelector("rs-thread");
    return { app, room, timeline, thread };
  }

  class RoomTracker {
    /** @param onChange (state) => void, state = { ok, roomId, rect, timeline } */
    constructor(onChange, { intervalMs = 400 } = {}) {
      this.onChange = onChange;
      this.intervalMs = intervalMs;
      this.state = { ok: false };
      this.timer = null;
    }

    start() {
      if (this.timer) return;
      this.check();
      // Hidden tabs skip the work (each check reads layout, which forces a reflow of Reddit's page).
      this.timer = setInterval(() => { if (!document.hidden) this.check(); }, this.intervalMs);
      window.addEventListener("resize", this.onResize = () => this.check());
      document.addEventListener("visibilitychange", this.onVisible = () => { if (!document.hidden) this.check(); });
    }

    stop() {
      clearInterval(this.timer);
      this.timer = null;
      window.removeEventListener("resize", this.onResize);
      document.removeEventListener("visibilitychange", this.onVisible);
    }

    check() {
      const parts = findRoomParts();
      const roomId = BRC.currentRoomIdFromPath ? BRC.currentRoomIdFromPath() : null;
      let next = { ok: false, roomId };
      if (parts && parts.timeline && roomId) {
        const threadOpen = !!(parts.thread && parts.thread.getBoundingClientRect().width > 0);
        const r = parts.timeline.getBoundingClientRect();
        if (!threadOpen && r.width > 50 && r.height > 50) {
          next = { ok: true, roomId, timeline: parts.timeline, rect: { x: r.x, y: r.y, w: r.width, h: r.height } };
        } else {
          next = { ok: false, roomId, timeline: parts.timeline, reason: threadOpen ? "thread" : "hidden" };
        }
      }
      if (next.timeline && BRC.overlay && BRC.overlay.host.previousSibling !== next.timeline) next.detached = true;
      const prev = this.state;
      const same = !next.detached && prev.ok === next.ok && prev.roomId === next.roomId && prev.timeline === next.timeline &&
        (!next.rect || (prev.rect && prev.rect.x === next.rect.x && prev.rect.y === next.rect.y && prev.rect.w === next.rect.w && prev.rect.h === next.rect.h));
      this.state = next;
      if (!same) this.onChange(next, prev);
      else if (next.ok && this.onTick) this.onTick(next); // e.g. re-assert hiding after Reddit re-renders
    }
  }

  // Hides / restores Reddit's native message list. Only the list inside rs-timeline is
  // hidden: rs-timeline itself stays visible because Reddit renders some dialogs (e.g. the
  // delete confirmation) inside it. visibility (not display) keeps everything laid out, so
  // the app still sends read receipts and tracks unread state.
  function setNativeHidden(timeline, hidden) {
    if (!timeline) return;
    const list = timeline.shadowRoot && timeline.shadowRoot.querySelector("rs-virtual-scroll-dynamic");
    const target = list || timeline;
    const want = hidden ? "hidden" : "";
    if (target.style.visibility !== want) target.style.visibility = want;
    if (list && timeline.style.visibility) timeline.style.visibility = ""; // undo older versions' whole-element hiding
  }

  Object.assign(BRC, { findRoomParts, RoomTracker, setNativeHidden });
})(globalThis.BRC || (globalThis.BRC = {}));
