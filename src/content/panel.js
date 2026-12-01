// Side panel for when no room view is showing (e.g. the chat home page):
// all-chats search. In a room, the overlay provides search instead.
(function (BRC) {
  "use strict";

  const { CSS, el } = BRC.ui;

  const PANEL_CSS = `
.tab-toggle { position: fixed; right: 0; top: 40%; z-index: 2147483646; writing-mode: vertical-rl;
  padding: 10px 6px; border: 1px solid var(--line); border-right: 0; border-radius: 8px 0 0 8px;
  background: var(--bg); color: var(--fg-2); box-shadow: var(--shadow); font-size: 12px; letter-spacing: .04em; }
.tab-toggle:hover { color: var(--accent); }
.tab-toggle { display: inline-flex; align-items: center; gap: 6px; }
.tab-toggle .icon { width: 14px; height: 14px; }
.panel { position: fixed; top: 0; right: 0; bottom: 0; width: min(460px, 100vw); z-index: 2147483647;
  display: flex; flex-direction: column; background: var(--bg); border-left: 1px solid var(--line); box-shadow: var(--shadow); }
header { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--line); }
header h1 { font-size: 15px; margin: 0; flex: 1; font-weight: 650; }
`;

  class Panel {
    constructor(app) {
      this.app = app;
      this.host = el("div", { id: "better-reddit-chat" });
      const root = this.host.attachShadow({ mode: "open" });
      root.append(el("style", { text: CSS + PANEL_CSS }));
      this.search = new BRC.SearchView(app, { allRooms: true, onPick: (doc) => { this.close(); app.navigate(doc.roomId, doc.threadRoot || doc.eventId); } });
      this.toggleBtn = el("button", { class: "tab-toggle", title: `Search chat (${BRC.shortcuts.keysText("search")})`, onclick: () => this.open() }, BRC.ui.icon("search"), el("span", { text: "Search chat" }));
      this.panel = el("div", { class: "panel", hidden: true, role: "dialog", "aria-label": "Chat search" },
        el("header", {},
          el("h1", { text: "Chat search" }),
          el("button", { class: "icon-btn", title: "Delete this extension's index", text: "Reset", onclick: () => this.reset() }),
          el("button", { class: "icon-btn", title: "Close (Esc)", "aria-label": "Close", onclick: () => this.close() }, BRC.ui.icon("close"))),
        this.search.root);
      this.panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.close(); } });
      root.append(this.toggleBtn, this.panel);
      document.documentElement.append(this.host);
    }

    // The tab is only offered when the room overlay isn't covering search.
    setAvailable(available) {
      this.toggleBtn.hidden = !available || !this.panel.hidden;
      if (!available) this.close(false);
    }

    get isOpen() { return !this.panel.hidden; }

    async open() {
      this.panel.hidden = false;
      this.toggleBtn.hidden = true;
      this.search.focus();
      this.search.setStatus("Indexing cached messages…");
      try {
        await this.app.sync();
      } catch (e) {
        this.search.setStatus(`Indexing failed: ${e.message}`, true);
        return;
      }
      this.search.run();
    }

    close(showTab = true) {
      this.panel.hidden = true;
      this.toggleBtn.hidden = !showTab;
    }

    async reset() {
      if (!confirm("Delete this extension's local index? Reddit's own data is not affected.")) return;
      await this.app.reset();
      await this.open();
    }
  }

  BRC.Panel = Panel;
})(globalThis.BRC || (globalThis.BRC = {}));
