// The unified room UI: sits exactly over Reddit's native message list, keeps
// Reddit's room list, header and composer, and adds search, date and media
// navigation. Fails safe: whenever the room view isn't recognized, it hides
// and Reddit's own UI shows.
(function (BRC) {
  "use strict";

  const { CSS, el } = BRC.ui;

  const OVERLAY_CSS = `
.overlay { position: fixed; display: flex; flex-direction: column; overflow: hidden;
  /* Reddit's own theme tokens (inherited into our shadow tree), ours as fallback. */
  background: var(--page-bg, var(--color-neutral-background, var(--bg))); color: var(--color-neutral-content-strong, var(--fg)); }
.toolbar { display: flex; align-items: center; gap: 2px; padding: 4px 8px; border-bottom: 1px solid var(--line); background: var(--page-bg, var(--bg)); min-height: 36px; }
.toolbar .icon-btn { font-size: 13px; }
.tool { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; flex: none; }
.tool .icon { width: 16px; height: 16px; }
.native-pill { display: inline-flex; align-items: center; gap: 6px; }
.toolbar .spacer { flex: 1; }
.toolbar .status { margin: 0 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 0 1 auto; }
.body-wrap { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.drawer { position: absolute; top: 0; right: 0; bottom: 0; width: min(440px, 100%); z-index: 4; display: flex; flex-direction: column;
  background: var(--bg); border-left: 1px solid var(--line); box-shadow: var(--shadow); }
.drawer-head { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--line); }
.drawer-head h2 { margin: 0; font-size: 14px; flex: 1; }
.set { display: flex; gap: 14px; align-items: center; justify-content: space-between; padding: 8px 0; cursor: pointer; }
.set + .set { border-top: 1px solid var(--line); }
.set.sub { padding-left: 14px; }
.set-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: 13px; }
.set-text .hint { line-height: 1.35; }
.switch { appearance: none; -webkit-appearance: none; flex: none; position: relative; width: 36px; height: 20px; margin: 0; border-radius: 10px; cursor: pointer;
  background: var(--bg-2); border: 1px solid var(--line); transition: background .15s, border-color .15s; }
.switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--fg-2); transition: transform .15s, background .15s; }
.switch:checked { background: var(--accent); border-color: var(--accent); }
.switch:checked::after { transform: translateX(16px); background: #fff; }
.switch:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.set-note { margin: 0 0 4px; }
.forms-box { display: block; cursor: default; }
.forms-box[hidden] { display: none; }
.forms { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0; }
.form-chip { display: inline-flex; align-items: center; gap: 4px; background: var(--bg-2); border: 1px solid var(--line); border-radius: 999px; padding: 1px 4px 1px 10px; font-size: 12px; }
.form-chip button { all: unset; cursor: pointer; padding: 0 5px; color: var(--fg-2); }
.form-chip button:hover { color: var(--fg); }
.form-add { display: flex; gap: 6px; align-items: center; margin-top: 2px; }
.form-add input { flex: 1; min-width: 0; font: inherit; font-size: 12px; background: var(--bg-2); color: var(--fg); border: 1px solid var(--line); border-radius: 6px; padding: 3px 8px; }
.form-add button { font: inherit; font-size: 12px; cursor: pointer; background: var(--bg-2); color: var(--fg); border: 1px solid var(--line); border-radius: 6px; padding: 3px 8px; }
.popover { position: absolute; top: 4px; left: 8px; z-index: 5; width: min(360px, calc(100% - 16px)); background: var(--bg);
  border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); padding: 10px; display: flex; flex-direction: column; gap: 8px; }
.native-pill { position: fixed; z-index: 1; border: 1px solid var(--line); background: var(--bg); color: var(--fg); border-radius: 999px;
  padding: 3px 12px; font-size: 12px; font-weight: 600; box-shadow: var(--shadow); }
.native-pill:hover { color: var(--accent); }
.tip { position: absolute; z-index: 8; pointer-events: none; display: flex; align-items: center; gap: 8px; white-space: nowrap;
  background: var(--fg); color: var(--bg); border-radius: 6px; padding: 4px 8px; font-size: 12px; box-shadow: var(--shadow); }
.shortcuts { left: auto; right: 8px; }
.shortcuts .drawer-head { padding: 0 0 4px; }
.shortcuts dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; margin: 0; align-items: center; font-size: 13px; }
.shortcuts dt { display: flex; gap: 4px; flex-wrap: wrap; }
.shortcuts dd { margin: 0; color: var(--fg-2); }
kbd { font: 600 11px/1.5 system-ui, sans-serif; background: var(--bg-2); border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 4px; padding: 0 6px; color: var(--fg); }
.tip kbd { background: transparent; color: inherit; border: 1px solid color-mix(in srgb, var(--bg) 35%, transparent); }
.export-row { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--line); padding-top: 8px; }
.export-row .hint { flex: 1; }
.settings-panel { position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; background: var(--page-bg, var(--bg)); }
.settings-layout { flex: 1; min-height: 0; display: flex; width: 100%; max-width: 880px; margin: 0 auto; }
.settings-nav { flex: none; width: 180px; padding: 16px 8px; display: flex; flex-direction: column; gap: 2px; }
.settings-nav button { text-align: left; border: 0; background: transparent; color: var(--fg-2); font: inherit; font-size: 14px; padding: 8px 12px; border-radius: 8px; cursor: pointer; }
.settings-nav button:hover { background: var(--bg-2); color: var(--fg); }
.settings-nav button[aria-selected="true"] { background: var(--bg-2); color: var(--fg); font-weight: 600; }
.settings-pages { flex: 1; min-width: 0; overflow-y: auto; padding: 16px 16px 32px; }
.settings-page h3 { margin: 4px 0 12px; font-size: 18px; }
.set-card { border: 1px solid var(--line); border-radius: 12px; padding: 4px 16px; }
.set-card > .set { padding: 12px 0; }
.set-card > .set.sub { padding-left: 16px; }
.set-card > .set + .set, .set-card > .set-note + .set { border-top: 1px solid var(--line); }
.set:has(input:disabled) { opacity: .5; cursor: default; }
.set-card > .set-note { margin: 0; padding: 0 0 10px; }
@media (max-width: 560px) {
  .settings-layout { flex-direction: column; }
  .settings-nav { flex-direction: row; width: auto; padding: 8px 12px 0; overflow-x: auto; }
}
.analytics-panel { position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; background: var(--page-bg, var(--bg)); }
`;

  // Keyboard shortcuts: the single source for the key handler (main.js), the toolbar
  // tooltips and the shortcut list. `mod` is Ctrl, or ⌘ on macOS. A combo with `key` matches
  // the typed character (layouts differ on where "/" is); others match the physical key.
  const IS_MAC = /Mac|iPhone|iPad/.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "");
  const SHORTCUTS = [
    { id: "search", label: "Search messages", combos: [{ mod: true, code: "KeyF" }, { mod: true, shift: true, code: "KeyF" }] },
    { id: "date", label: "Jump to date", combos: [{ mod: true, shift: true, code: "KeyD" }] },
    { id: "media", label: "Links & media", combos: [{ mod: true, shift: true, code: "KeyM" }] },
    { id: "export", label: "Export chat", combos: [{ mod: true, shift: true, code: "KeyX" }] },
    { id: "analytics", label: "Analytics", combos: [{ mod: true, shift: true, code: "KeyA" }] },
    { id: "native", label: "Switch to Reddit's view and back", combos: [{ alt: true, shift: true, code: "KeyR" }] },
    { id: "help", label: "Keyboard shortcuts", combos: [{ mod: true, key: "/" }] },
    { id: "close", label: "Close the open panel", fixed: "Esc" },
    { id: "latest", label: "Jump to latest message", fixed: "End" },
  ];
  const byId = new Map(SHORTCUTS.map((s) => [s.id, s]));
  const KEY_NAMES = { Slash: "/" };
  const comboKey = (c) => c.key || KEY_NAMES[c.code] || c.code.replace(/^Key|^Digit/, "");

  // Display text, e.g. "Ctrl+Shift+D" / "⌘⇧D".
  function formatCombo(c) {
    const parts = [];
    if (c.mod) parts.push(IS_MAC ? "⌘" : "Ctrl");
    if (c.alt) parts.push(IS_MAC ? "⌥" : "Alt");
    if (c.shift) parts.push(IS_MAC ? "⇧" : "Shift");
    parts.push(comboKey(c));
    return parts.join(IS_MAC ? "" : "+");
  }
  // aria-keyshortcuts syntax, e.g. "Control+Shift+D".
  const ariaCombo = (c) => [c.mod && (IS_MAC ? "Meta" : "Control"), c.alt && "Alt", c.shift && "Shift", comboKey(c)].filter(Boolean).join("+");
  const keysText = (id) => { const s = byId.get(id); return s.fixed || formatCombo(s.combos[0]); };

  // The shortcut id for a keydown event, or null.
  function matchShortcut(e) {
    const mod = IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    for (const s of SHORTCUTS) {
      for (const c of s.combos || []) {
        if (!!c.mod !== mod || !!c.alt !== e.altKey) continue;
        if (c.key ? e.key === c.key : (e.code === c.code && !!c.shift === e.shiftKey)) return s.id;
      }
    }
    return null;
  }
  BRC.shortcuts = { SHORTCUTS, matchShortcut, keysText, formatCombo };

  class Overlay {
    constructor(app) {
      this.app = app;
      this.state = { ok: false };
      this.mode = "enhanced"; // or "native"
      this.roomId = null;
      this.live = null;
      this.notified = new Set();
      this.pendingFocus = null;
      this.backfillAbort = null;
      this.build();
      this.tracker = new BRC.RoomTracker((s, prev) => this.onRoomState(s, prev));
      this.tracker.onTick = (s) => BRC.setNativeHidden(s.timeline, this.mode === "enhanced");
    }

    build() {
      // Custom tag + display:contents: adds no box to Reddit's layout and matches none of its styles.
      this.host = document.createElement("brc-overlay");
      this.host.id = "better-reddit-chat-overlay";
      this.host.style.display = "contents";
      const root = this.host.attachShadow({ mode: "open" });
      root.append(el("style", { text: CSS + OVERLAY_CSS }));

      this.timeline = new BRC.TimelineView(this.app, { actions: true, toast: (t) => this.toast(t) });
      this.status = el("span", { class: "status", role: "status" });
      const { icon } = BRC.ui;
      // Toolbar buttons show their shortcut in a tooltip (see initTips) instead of a title.
      const btn = (iconName, text, id, onclick) => {
        const s = byId.get(id);
        return el("button", { class: "icon-btn tool", "aria-label": text, "data-tip": s.label, "data-keys": keysText(id),
          "aria-keyshortcuts": s.combos.map(ariaCombo).join(" "), onclick }, icon(iconName), text ? el("span", { text }) : null);
      };
      this.searchBtn = btn("search", "Search", "search", () => this.toggleDrawer("search"));
      this.dateBtn = btn("calendar", "Date", "date", () => this.toggleCalendar());
      this.mediaBtn = btn("image", "Media", "media", () => this.toggleDrawer("media"));
      this.exportBtn = btn("download", "Export", "export", () => this.toggleExportPopover());
      this.analyticsBtn = btn("chart", "Analytics", "analytics", () => this.toggleAnalytics());
      this.settingsBtn = el("button", { class: "icon-btn tool", "aria-label": "Settings", "data-tip": "Settings", "data-keys": "", onclick: () => this.toggleSettings() }, icon("settings"));
      this.nativeBtn = btn("chat", "Reddit view", "native", () => this.setMode("native"));
      this.helpBtn = btn("keyboard", "", "help", () => this.toggleShortcutList());
      this.helpBtn.setAttribute("aria-label", "Keyboard shortcuts");
      const toolbar = el("div", { class: "toolbar", role: "toolbar", "aria-label": "Chat tools" },
        this.searchBtn, this.dateBtn, this.mediaBtn, this.exportBtn, this.analyticsBtn, this.status, el("span", { class: "spacer" }), this.helpBtn, this.settingsBtn, this.nativeBtn);

      this.search = new BRC.SearchView(this.app, { onPick: (doc) => this.pick(doc) });
      this.media = new BRC.MediaView(this.app, { onPick: (rec) => { this.closeDrawer(); this.timeline.scrollToEvent(rec.eventId); } });
      this.drawerTitle = el("h2");
      this.drawerBody = el("div", { style: { display: "flex", flexDirection: "column", flex: "1", minHeight: "0" } });
      this.drawer = el("div", { class: "drawer", hidden: true, role: "dialog" },
        el("div", { class: "drawer-head" }, this.drawerTitle, el("button", { class: "icon-btn", title: "Close (Esc)", "aria-label": "Close", onclick: () => this.closeDrawer() }, icon("close"))),
        this.drawerBody);
      this.drawer.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.closeDrawer(); } });
      this.timeline.scroller.tabIndex = -1;
      this.timeline.scroller.addEventListener("keydown", (e) => { if (e.key === "End" && !e.target.closest("input, textarea")) { e.preventDefault(); this.timeline.scrollToLatest(); } });

      this.progress = el("progress", { hidden: true });
      this.historyText = el("div", { class: "status" });
      this.backfillAll = el("button", { class: "secondary", text: "Download all chats", title: "Fetch every chat's history so “All chats” search covers everything", onclick: () => this.runBackfill({ all: true }) });
      this.backfillCancel = el("button", { class: "secondary", text: "Cancel", hidden: true, onclick: () => this.backfillAbort && this.backfillAbort.abort() });
      this.historyPop = el("div", { class: "popover", hidden: true, role: "dialog", "aria-label": "Export chat" },
        el("div", { class: "export-row" }, el("span", { class: "hint", text: "Export this chat" }),
          el("button", { class: "secondary", text: "JSON", title: "Every stored message with metadata, as JSON", onclick: () => this.exportChat("json") }),
          el("button", { class: "secondary", text: "CSV", title: "One row per message, for spreadsheets", onclick: () => this.exportChat("csv") }),
          el("button", { class: "secondary", text: "Close", onclick: () => { this.historyPop.hidden = true; } })),
        this.historyText,
        el("div", { class: "hint", text: "History downloads automatically when you open a chat. To make “All chats” search cover everything, download the rest here." }),
        el("div", { class: "row" }, this.backfillAll, this.backfillCancel),
        this.progress);

      this.notifyToggle = el("input", { type: "checkbox", class: "switch", role: "switch", id: "brc-notify" });
      this.notifyToggle.checked = this.notifyOn;
      this.notifyToggle.addEventListener("change", () => this.setNotify(this.notifyToggle.checked));
      this.previewToggle = el("input", { type: "checkbox", class: "switch", role: "switch", id: "brc-preview" });
      this.previewToggle.checked = this.notifyPreview;
      this.previewToggle.addEventListener("change", () => { this.notifyPreview = this.previewToggle.checked; });
      this.notifyNote = el("div", { class: "hint set-note", hidden: true });
      this.preciseToggle = el("input", { type: "checkbox", class: "switch", role: "switch", id: "brc-precise" });
      this.preciseToggle.checked = this.preciseOn;
      this.preciseToggle.addEventListener("change", () => this.setPrecise(this.preciseToggle.checked));
      this.preciseNote = el("div", { class: "hint set-note", hidden: true });
      this.stretchToggle = el("input", { type: "checkbox", class: "switch", role: "switch", id: "brc-stretch" });
      try { this.stretchToggle.checked = localStorage.getItem("brc:merge-stretched") === "on"; } catch { /* storage blocked */ }
      this.stretchToggle.addEventListener("change", () => {
        try { localStorage.setItem("brc:merge-stretched", this.stretchToggle.checked ? "on" : "off"); } catch { /* storage blocked */ }
        this.stretchForms.hidden = !this.stretchToggle.checked;
        if (!this.analyticsPanel.hidden) this.refreshAnalytics();
      });
      // Fixed spellings: every stretch of one of these counts as the word itself ("mm", "mmmmmm" → "mmm").
      const saveForms = (list) => {
        try { localStorage.setItem("brc:stretch-forms", JSON.stringify(list)); } catch { /* storage blocked */ }
        drawForms();
        if (!this.analyticsPanel.hidden) this.refreshAnalytics();
      };
      const forms = () => { try { return BRC.analytics.parseForms(localStorage.getItem("brc:stretch-forms")); } catch { return [...BRC.analytics.DEFAULT_FORMS]; } };
      const formList = el("div", { class: "forms" });
      const formInput = el("input", { type: "text", placeholder: "Add a word, e.g. hmm", maxlength: "30", "aria-label": "Add a word", spellcheck: "false" });
      const formNote = el("div", { class: "hint", hidden: true });
      const drawForms = () => {
        formList.replaceChildren(...forms().map((f) => el("span", { class: "form-chip" }, f,
          el("button", { type: "button", "aria-label": `Remove ${f}`, text: "×", onclick: () => saveForms(forms().filter((x) => x !== f)) }))));
      };
      const addForm = () => {
        const w = formInput.value.trim().toLowerCase();
        formNote.hidden = true;
        if (!w) return;
        const squash = (x) => x.replace(/(\p{L})\1+/gu, "$1");
        const list = forms();
        if (!/^\p{L}{2,30}$/u.test(w)) { formNote.textContent = "Letters only, 2 to 30 of them."; formNote.hidden = false; return; }
        const clash = list.find((x) => squash(x) === squash(w));
        if (clash) { formNote.textContent = `“${clash}” already covers “${w}”.`; formNote.hidden = false; return; }
        formInput.value = "";
        saveForms([...list, w]);
      };
      formInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addForm(); } });
      this.stretchForms = el("div", { class: "set sub forms-box", hidden: !this.stretchToggle.checked },
        el("span", { class: "set-text" },
          el("span", { text: "Fixed spellings" }),
          el("span", { class: "hint", text: "Every stretch of these letters counts as the word itself: “mm” and “mmmmmm” count as “mmm”. Repeated syllables count too: “haha” takes “hahahahaha” and “ahaha”, “lol” takes “lolol”." }),
          formList,
          el("span", { class: "form-add" }, formInput, el("button", { type: "button", text: "Add", onclick: addForm }),
            el("button", { type: "button", text: "Reset", onclick: () => saveForms(BRC.analytics.DEFAULT_FORMS) })),
          formNote));
      drawForms();
      // Debugging: console logs for diagnosing slowness and hover problems (numbers, tag names and
      // code errors only, never message text), plus switching the bridge's listener-leak fix off.
      // Both are read when the page loads, so they apply after a reload.
      const flag = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
      const setFlag = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* storage blocked */ } };
      this.debugToggle = el("input", { type: "checkbox", class: "switch", role: "switch", id: "brc-debug" });
      this.debugToggle.checked = flag("brc:debug") === "on";
      this.leakfixToggle = el("input", { type: "checkbox", class: "switch", role: "switch", id: "brc-leakfix-off" });
      this.leakfixToggle.checked = flag("brc:leakfix") === "off";
      this.debugNote = el("div", { class: "hint set-note", text: "Reload the page to apply.", hidden: true });
      const leakfixRow = () => this.leakfixToggle.closest("label");
      this.debugToggle.addEventListener("change", () => {
        const on = this.debugToggle.checked;
        setFlag("brc:debug", on ? "on" : null);
        if (!on) { setFlag("brc:leakfix", null); this.leakfixToggle.checked = false; }
        leakfixRow().hidden = !on;
        this.debugNote.hidden = false;
      });
      this.leakfixToggle.addEventListener("change", () => {
        setFlag("brc:leakfix", this.leakfixToggle.checked ? "off" : null);
        this.debugNote.hidden = false;
      });
      const setting = (input, title, desc, cls = "") => el("label", { class: `set ${cls}`.trim(), for: input.id },
        el("span", { class: "set-text" }, el("span", { text: title }), desc ? el("span", { class: "hint", text: desc }) : null), input);
      // One page per group, picked from a rail on the left (a row of tabs on narrow windows).
      const pages = [
        ["Notifications", [
          setting(this.notifyToggle, "Notify me of new messages", "While this tab isn't focused, for the open chat. Can arrive a little late."),
          setting(this.previewToggle, "Show the message text", "Off shows only “New message”.", "sub"),
          this.notifyNote]],
        ["Analytics", [
          setting(this.preciseToggle, "Use my precise location", "For the sunrise and sunset bands. Rounded to about 1 km, kept in this browser."),
          this.preciseNote,
          setting(this.stretchToggle, "Merge stretched words", "Count “yeeees” and “aaaaahhhh” with their normal spelling in the word cloud."),
          this.stretchForms]],
        ["Debugging", [
          setting(this.debugToggle, "Debug logging", "Timings, hover checks and errors in the console. Never message text."),
          setting(this.leakfixToggle, "Turn off the leak fix", "For testing whether it causes a problem.", "sub"),
          this.debugNote]],
      ];
      const tabs = pages.map(([name]) => el("button", { type: "button", role: "tab", text: name }));
      const cards = pages.map(([name, rows]) => el("section", { class: "settings-page", role: "tabpanel", "aria-label": name }, el("h3", { text: name }), el("div", { class: "set-card" }, ...rows)));
      const showPage = (i) => { tabs.forEach((t, j) => { t.setAttribute("aria-selected", String(i === j)); cards[j].hidden = i !== j; }); };
      tabs.forEach((t, i) => t.addEventListener("click", () => showPage(i)));
      showPage(0);
      const syncPreview = () => { this.previewToggle.disabled = !this.notifyToggle.checked; };
      this.notifyToggle.addEventListener("change", syncPreview);
      syncPreview();
      this.settingsPop = el("div", { class: "settings-panel", hidden: true, role: "dialog", "aria-label": "Settings" },
        el("div", { class: "drawer-head" }, el("h2", { text: "Settings" }),
          el("button", { class: "icon-btn", "aria-label": "Close (Esc)", onclick: () => { this.settingsPop.hidden = true; } }, icon("close"))),
        el("div", { class: "settings-layout" },
          el("nav", { class: "settings-nav", role: "tablist", "aria-label": "Settings sections" }, ...tabs),
          el("div", { class: "settings-pages" }, ...cards)));
      this.leakfixToggle.closest("label").hidden = !this.debugToggle.checked;
      this.settingsPop.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.settingsPop.hidden = true; } });

      this.shortcutList = el("div", { class: "popover shortcuts", hidden: true, role: "dialog", "aria-label": "Keyboard shortcuts" },
        el("div", { class: "drawer-head" }, el("h2", { text: "Keyboard shortcuts" }),
          el("button", { class: "icon-btn", "aria-label": "Close", onclick: () => { this.shortcutList.hidden = true; } }, icon("close"))),
        el("dl", {}, ...SHORTCUTS.flatMap((sc) => [el("dt", {}, ...(sc.fixed ? [sc.fixed] : sc.combos.map(formatCombo)).map((k) => el("kbd", { text: k }))), el("dd", { text: sc.label })])));
      this.shortcutList.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.shortcutList.hidden = true; } });

      this.analytics = new BRC.AnalyticsView(this.app, {
        onPickTime: (ts) => { this.closeAnalytics(); this.timeline.scrollToTime(ts); },
        onSearch: (query) => { this.search.setQuery(query); this.openDrawer("search"); },
      });
      this.analyticsNote = el("span", { class: "hint" });
      this.analyticsPanel = el("div", { class: "analytics-panel", hidden: true, role: "dialog", "aria-label": "Analytics" },
        el("div", { class: "drawer-head" }, el("h2", { text: "Analytics" }), this.analyticsNote,
          el("button", { class: "icon-btn", "aria-label": "Close (Esc)", onclick: () => this.closeAnalytics() }, icon("close"))),
        this.analytics.root);
      this.analyticsPanel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.closeAnalytics(); } });

      this.toastEl = el("div", { class: "toast", hidden: true, role: "status" });
      this.bodyWrap = el("div", { class: "body-wrap" }, this.timeline.root, this.analyticsPanel, this.drawer, this.historyPop, this.settingsPop, this.shortcutList, this.toastEl);
      this.box = el("div", { class: "overlay", hidden: true }, toolbar, this.bodyWrap);
      this.nativePill = el("button", { class: "native-pill", hidden: true, title: `Back to the enhanced view (${keysText("native")})`, onclick: () => this.setMode("enhanced") }, icon("refresh"), el("span", { text: "Enhanced view" }));
      this.tip = el("div", { class: "tip", role: "tooltip", hidden: true });
      this.box.append(this.tip);
      root.append(this.box, this.nativePill);
      this.initTips(toolbar);
      this.toolbar = toolbar;
      this.initDismiss();
      document.documentElement.append(this.host); // parked until a room view appears (see attach)
    }

    start() { this.tracker.start(); }

    get active() { return this.state.ok && this.mode === "enhanced"; }

    // ---- shortcuts and tooltips -------------------------------------------------

    // Runs a shortcut from main.js's key handler. Returns false to let the browser have the key.
    runShortcut(id, e) {
      if (id === "search") {
        // A second Ctrl+F in the search box goes to the browser's own find bar.
        if (this.mode === "enhanced" && !this.drawer.hidden && this.drawerKind === "search" && e.composedPath().includes(this.search.input)) return false;
        if (this.mode !== "enhanced") this.setMode("enhanced");
        if (this.drawer.hidden || this.drawerKind !== "search") this.openDrawer("search"); else this.search.focus();
        return true;
      }
      if (id === "native") { this.setMode(this.mode === "enhanced" ? "native" : "enhanced"); return true; }
      if (this.mode !== "enhanced") this.setMode("enhanced");
      if (id === "date") this.toggleCalendar();
      else if (id === "media") this.toggleDrawer("media");
      else if (id === "export") this.toggleExportPopover();
      else if (id === "analytics") this.toggleAnalytics();
      else if (id === "help") this.toggleShortcutList();
      else return false;
      return true;
    }

    get panelsOpen() {
      return !this.drawer.hidden || !this.historyPop.hidden || !this.analyticsPanel.hidden || !this.shortcutList.hidden
        || !this.settingsPop.hidden || !this.timeline.calendar.hidden;
    }

    // Closes the open panels on a pointer press outside them, or on typing into an editable field
    // outside them (Reddit's composer). Toolbar buttons and the date pill handle their own toggling.
    initDismiss() {
      const inside = (path) => path.some((n) => n === this.toolbar || n === this.timeline.datePill || n === this.drawer || n === this.historyPop
        || n === this.analyticsPanel || n === this.shortcutList || n === this.settingsPop || n === this.timeline.calendar);
      const editable = (n) => n.isContentEditable || n.tagName === "TEXTAREA" || (n.tagName === "INPUT" && !/^(checkbox|radio|button|submit|range)$/.test(n.type));
      document.addEventListener("pointerdown", (e) => {
        if (this.mode !== "enhanced" || !this.panelsOpen) return;
        if (!inside(e.composedPath())) this.closePanels();
      }, true);
      document.addEventListener("keydown", (e) => {
        if (this.mode !== "enhanced" || !this.panelsOpen) return;
        if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
        const path = e.composedPath();
        if (!inside(path) && path.some((n) => n.nodeType === 1 && editable(n))) this.closePanels();
      }, true);
    }

    // Closes every panel except `keep`.
    closePanels(keep) {
      if (keep !== "drawer") this.closeDrawer();
      if (keep !== "export") this.historyPop.hidden = true;
      if (keep !== "analytics") this.closeAnalytics();
      if (keep !== "help") this.shortcutList.hidden = true;
      if (keep !== "settings") this.settingsPop.hidden = true;
      if (keep !== "date") this.timeline.closeCalendar();
    }

    toggleCalendar() {
      if (!this.timeline.calendar.hidden) return this.timeline.closeCalendar();
      this.closePanels("date");
      this.timeline.openCalendar();
    }

    toggleShortcutList() {
      const open = this.shortcutList.hidden;
      this.closePanels("help");
      this.shortcutList.hidden = !open;
      if (open) this.shortcutList.querySelector("button").focus();
    }

    // Label and keys below a toolbar button, after a short delay; also on keyboard focus.
    initTips(toolbar) {
      let timer = null;
      const hide = () => { clearTimeout(timer); this.tip.hidden = true; };
      const show = (b) => {
        this.tip.replaceChildren(el("span", { text: b.dataset.tip }), ...(b.dataset.keys ? [el("kbd", { text: b.dataset.keys })] : []));
        this.tip.hidden = false;
        // The tip lives in .overlay (positioned), so coordinates are relative to it.
        const r = b.getBoundingClientRect(), box = this.box.getBoundingClientRect(), w = this.tip.offsetWidth;
        const left = Math.min(Math.max(r.left + r.width / 2 - w / 2 - box.left, 4), box.width - w - 4);
        Object.assign(this.tip.style, { left: `${left}px`, top: `${r.bottom - box.top + 6}px` });
      };
      for (const b of toolbar.querySelectorAll("[data-tip]")) {
        b.addEventListener("pointerenter", () => { clearTimeout(timer); timer = setTimeout(() => show(b), 400); });
        b.addEventListener("pointerleave", hide);
        b.addEventListener("focus", () => { if (b.matches(":focus-visible")) show(b); });
        b.addEventListener("blur", hide);
        b.addEventListener("click", hide);
      }
    }

    // ---- mounting -----------------------------------------------------------

    onRoomState(s, prev) {
      if (prev.timeline && prev.timeline !== s.timeline) BRC.setNativeHidden(prev.timeline, false);
      this.state = s;
      if (s.roomId !== this.roomId) this.enterRoom(s.roomId);
      this.layout();
    }

    // Lives right after Reddit's rs-timeline inside rs-room's shadow root, so paint order
    // follows Reddit's own: above the (hidden) native list and the room containers, below
    // the composer and its popups (GIF picker, menus), which come later in the tree.
    // Moving the host re-connects the Reddit elements hosted in our rows, which re-adds listeners
    // they never remove; the page-world bridge records them between these two events (bridge.js).
    attach(timeline) {
      if (!(timeline && timeline.isConnected && this.host.previousSibling !== timeline)) return;
      document.dispatchEvent(new CustomEvent("brc:host-move-start"));
      try {
        timeline.after(this.host);
      } finally {
        document.dispatchEvent(new CustomEvent("brc:host-move-end"));
      }
    }

    // Match Reddit's own view: paint the background Reddit paints behind its message list
    // (the first opaque ancestor of rs-timeline, rs-app today), and pick our light/dark tokens
    // from it. That is Reddit's theme, which can differ from the OS setting the media query sees.
    syncTheme(timeline) {
      let bg = null;
      for (let n = timeline; n && !bg; n = n.parentElement || (n.getRootNode() && n.getRootNode().host)) {
        const c = getComputedStyle(n).backgroundColor;
        const m = c.match(/[\d.]+/g);
        if (m && m.length >= 3 && !(m.length > 3 && +m[3] === 0)) bg = { css: c, rgb: m.slice(0, 3).map(Number) };
      }
      if (!bg) return;
      if (this.host.style.getPropertyValue("--page-bg") !== bg.css) this.host.style.setProperty("--page-bg", bg.css);
      const [r, g, b] = bg.rgb;
      const want = (0.299 * r + 0.587 * g + 0.114 * b) < 128 ? "dark" : "light";
      if (this.host.dataset.scheme !== want) this.host.dataset.scheme = want;
    }

    layout() {
      const s = this.state;
      if (s.timeline) this.attach(s.timeline);
      const enhanced = s.ok && this.mode === "enhanced";
      this.box.hidden = !enhanced;
      if (enhanced && s.timeline) this.syncTheme(s.timeline);
      this.nativePill.hidden = !(s.ok && this.mode === "native");
      if (s.timeline) BRC.setNativeHidden(s.timeline, enhanced);
      if (!s.ok) return;
      const { x, y, w, h } = s.rect;
      // An ancestor with container-type/transform (rs-app has container-type) becomes the
      // containing block for position:fixed, so measure where we landed and correct by the offset.
      const place = (node, left, top) => {
        Object.assign(node.style, { left: `${left}px`, top: `${top}px` });
        const r = node.getBoundingClientRect();
        if (r.width || r.height) {
          const dx = r.x - left, dy = r.y - top;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) Object.assign(node.style, { left: `${left - dx}px`, top: `${top - dy}px` });
        }
      };
      Object.assign(this.box.style, { width: `${w}px`, height: `${h}px` });
      if (!this.box.hidden) place(this.box, x, y);
      if (!this.nativePill.hidden) place(this.nativePill, x + w - 150, y + 8);
    }

    setMode(mode) {
      this.mode = mode;
      this.layout();
      if (mode === "enhanced" && this.roomId) this.reloadTimeline();
    }

    // Auto-download setting (per browser profile), on by default.
    get autoHistory() {
      try { return localStorage.getItem("brc:auto-history") !== "off"; } catch { return true; }
    }
    set autoHistory(on) {
      try { localStorage.setItem("brc:auto-history", on ? "on" : "off"); } catch { /* storage blocked */ }
    }

    // ---- settings: notifications -------------------------------------------

    get notifyOn() {
      try { return localStorage.getItem("brc:notify") === "on" && typeof Notification !== "undefined" && Notification.permission === "granted"; } catch { return false; }
    }
    get notifyPreview() {
      try { return localStorage.getItem("brc:notify-preview") !== "off"; } catch { return true; }
    }
    set notifyPreview(on) {
      try { localStorage.setItem("brc:notify-preview", on ? "on" : "off"); } catch { /* storage blocked */ }
    }

    // ---- settings: precise location ------------------------------------------

    get preciseOn() {
      try { return localStorage.getItem("brc:precise") === "on" && !!BRC.sun.parseLatLon(localStorage.getItem("brc:precise-loc")); } catch { return false; }
    }

    // Asks the browser for the device position once and keeps it, rounded to ~1 km, in this browser only.
    async setPrecise(on) {
      const say = (t) => { this.preciseNote.textContent = t; this.preciseNote.hidden = !t; };
      say("");
      let enabled = false;
      if (on) {
        if (!navigator.geolocation) say("This browser doesn't support location.");
        else {
          try {
            const pos = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { timeout: 15000, maximumAge: 86400000 }));
            const r = (n) => Math.round(n * 100) / 100;
            localStorage.setItem("brc:precise-loc", `${r(pos.coords.latitude)},${r(pos.coords.longitude)}`);
            enabled = true;
          } catch (err) {
            say(err && err.code === 1 ? "Location is blocked for reddit.com. Allow it in the site settings, then try again." : "Couldn't get your location.");
          }
        }
      }
      try { localStorage.setItem("brc:precise", enabled ? "on" : "off"); if (!enabled) localStorage.removeItem("brc:precise-loc"); } catch { /* storage blocked */ }
      this.preciseToggle.checked = enabled;
      if (!this.analyticsPanel.hidden) this.refreshAnalytics();
    }

    toggleSettings() {
      const open = this.settingsPop.hidden;
      this.closePanels("settings");
      this.settingsPop.hidden = !open;
    }

    // Turning it on asks the browser for permission (from the click, as browsers require).
    async setNotify(on) {
      const say = (t) => { this.notifyNote.textContent = t; this.notifyNote.hidden = !t; };
      say("");
      let enabled = false;
      if (on) {
        if (typeof Notification === "undefined") say("This browser doesn't support notifications.");
        else {
          let perm = Notification.permission;
          if (perm === "default") { try { perm = await Notification.requestPermission(); } catch { perm = "denied"; } }
          enabled = perm === "granted";
          if (!enabled) say("Notifications are blocked for reddit.com. Allow them in the site settings, then try again.");
        }
      }
      try { localStorage.setItem("brc:notify", enabled ? "on" : "off"); } catch { /* storage blocked */ }
      this.notifyToggle.checked = enabled;
    }

    // New messages (thread replies too) from others while the tab is in the background or unfocused.
    notifyNew(changed) {
      if (!this.notifyOn || (document.hasFocus() && !document.hidden)) return;
      const roomId = this.roomId;
      const fresh = BRC.pickNotifiable(changed, { selfId: this.app.selfUserId(), isBlocked: (u) => this.app.isBlocked(u, roomId), seen: this.notified });
      const room = this.app.roomLabel(roomId);
      for (const rec of fresh.slice(-3)) { // a burst shows the latest few, not a flood
        const { title, body } = BRC.describeNotification(rec, { preview: this.notifyPreview, sender: this.app.displayName(rec.sender), room });
        try {
          const n = new Notification(title, { body, tag: `brc:${roomId}`, renotify: true, silent: false });
          n.onclick = () => { window.focus(); n.close(); };
        } catch { /* blocked or unsupported */ }
      }
    }

    async enterRoom(roomId) {
      if (this.live) this.live.stop();
      this.live = null;
      // A background download for the chat we're leaving stops here (progress is saved).
      if (this.backfillJob && this.backfillJob.auto) this.backfillAbort.abort();
      this.roomId = roomId;
      this.closePanels();
      if (!roomId) return;
      await this.reloadTimeline();
      if (roomId !== this.roomId) return;
      // Messages already on screen are not news.
      this.notified = new Set(this.timeline.items.slice(-100).map((m) => m.eventId));
      this.live = this.app.createLive(roomId, (change) => this.onLive(change));
      this.live.start();
      if (this.autoHistory) this.runBackfill({ all: false, auto: true });
    }

    async reloadTimeline() {
      const roomId = this.roomId;
      const items = await this.app.timeline(roomId);
      if (roomId !== this.roomId) return;
      const room = await this.app.roomInfo(roomId);
      if (roomId !== this.roomId) return;
      const focus = this.pendingFocus && this.pendingFocus.roomId === roomId ? this.pendingFocus.eventId : undefined;
      this.pendingFocus = null;
      this.timeline.setItems(roomId, items, { focusEventId: focus, chatType: room.chatType });
      this.updateHistoryStatus();
    }

    onLive(change) {
      this.notifyNew(change.changed);
      this.timeline.apply(change);
      this.app.indexChanged(change);
      if (!this.drawer.hidden && this.drawerKind === "media") this.media.load(this.timeline.items);
      if (!this.analyticsPanel.hidden && !this.analyticsTimer) {
        this.analyticsTimer = setTimeout(() => { this.analyticsTimer = null; if (!this.analyticsPanel.hidden) this.refreshAnalytics(); }, 2000);
      }
    }

    // Called on composer activity so our view picks up the user's own message fast.
    hurry() { if (this.live) this.live.hurry(); }

    // Reddit's composer just sent `text`: show it immediately until the real event arrives.
    echo(text) {
      if (!this.active || !text) return;
      this.timeline.addPending(text);
      this.hurry();
    }

    // ---- drawers ------------------------------------------------------------

    toggleDrawer(kind) {
      if (!this.drawer.hidden && this.drawerKind === kind) return this.closeDrawer();
      this.openDrawer(kind);
    }

    async openDrawer(kind) {
      this.drawerKind = kind;
      this.closePanels("drawer");
      this.drawerTitle.textContent = kind === "search" ? "Search" : "Links & media";
      this.drawerBody.replaceChildren(kind === "search" ? this.search.root : this.media.root);
      this.drawer.hidden = false;
      this.searchBtn.setAttribute("aria-pressed", String(kind === "search"));
      this.mediaBtn.setAttribute("aria-pressed", String(kind === "media"));
      if (kind === "search") {
        this.search.focus();
        await this.app.sync();
        this.search.run();
      } else {
        this.media.load(this.timeline.items);
      }
    }

    closeDrawer() {
      this.drawer.hidden = true;
      this.searchBtn.setAttribute("aria-pressed", "false");
      this.mediaBtn.setAttribute("aria-pressed", "false");
    }

    // Search result → same room: scroll our timeline; not found (thread root only): open Reddit's thread view; other room: navigate.
    pick(doc) {
      if (doc.roomId === this.roomId) {
        if (this.timeline.scrollToEvent(doc.eventId)) return;
        if (doc.threadRoot) return this.app.openThread(doc.roomId, doc.threadRoot);
      }
      this.pendingFocus = { roomId: doc.roomId, eventId: doc.threadRoot || doc.eventId };
      this.closeDrawer();
      this.app.navigate(doc.roomId);
    }

    // ---- analytics ----------------------------------------------------------

    toggleAnalytics() {
      if (!this.analyticsPanel.hidden) return this.closeAnalytics();
      this.closePanels("analytics");
      this.analyticsPanel.hidden = false;
      this.analyticsBtn.setAttribute("aria-pressed", "true");
      this.refreshAnalytics();
      this.analyticsPanel.querySelector("button").focus();
    }

    closeAnalytics() {
      if (!this.analyticsPanel || this.analyticsPanel.hidden) return;
      this.analyticsPanel.hidden = true;
      this.analyticsBtn.setAttribute("aria-pressed", "false");
    }

    async refreshAnalytics() {
      const roomId = this.roomId;
      this.analytics.load(this.timeline.items);
      const room = roomId && await this.app.roomInfo(roomId);
      if (roomId !== this.roomId) return;
      const items = this.timeline.items;
      this.analyticsNote.textContent = !items.length ? "" : room && room.reachedStart
        ? `Complete history · thread replies included`
        : `Covers messages back to ${BRC.ui.fmtDay(items[0].ts)} · history is still downloading`;
    }

    // ---- export ---------------------------------------------------------------

    // Saves everything stored for the open chat (thread replies included) as a file.
    async exportChat(format) {
      const roomId = this.roomId;
      if (!roomId) return;
      const [messages, room] = await Promise.all([this.app.roomMessages(roomId), this.app.roomInfo(roomId)]);
      const records = BRC.exporter.exportRecords(messages, {
        displayName: (u) => this.app.displayName(u), isBlocked: (u) => this.app.isBlocked(u, roomId), mediaUrl: (mxc) => BRC.ui.mediaUrl(mxc),
      });
      const label = this.app.roomLabel(roomId);
      const complete = !!(room && room.reachedStart);
      const text = format === "csv" ? BRC.exporter.toCSV(records) : BRC.exporter.toJSON({
        chat: { id: roomId, name: label, url: `https://www.reddit.com/chat/room/${encodeURIComponent(roomId)}` },
        exportedAt: new Date().toISOString(), completeHistory: complete,
        note: "Main timeline and thread replies. Deleted messages and blocked users are left out.",
      }, records);
      const url = URL.createObjectURL(new Blob([text], { type: format === "csv" ? "text/csv;charset=utf-8" : "application/json" }));
      const a = el("a", { href: url, download: BRC.exporter.fileName(label, format) });
      this.host.shadowRoot.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      this.toast(`Exported ${records.length.toLocaleString()} messages${complete ? "" : " (history not fully downloaded yet)"}`);
    }

    // ---- history download ---------------------------------------------------

    toggleExportPopover() {
      const open = this.historyPop.hidden;
      this.closePanels("export");
      this.historyPop.hidden = !open;
      if (open) this.updateHistoryStatus();
    }

    async updateHistoryStatus() {
      if (!this.roomId || this.backfillAbort) return;
      const room = await this.app.roomInfo(this.roomId);
      const n = this.timeline.items.length;
      const { main, replies } = await this.app.roomCounts(this.roomId);
      this.historyText.classList.remove("error");
      this.historyText.textContent = `${(main + replies).toLocaleString()} messages stored${replies ? ` (${replies.toLocaleString()} in threads)` : ""} · ${room.reachedStart ? "complete history" : n ? `back to ${BRC.ui.fmtDay(this.timeline.items[0].ts)}, may have gaps` : "nothing yet"}`;
    }

    // Merges what's been stored so far into the open timeline, keeping the reader's place.
    async mergeStored(roomId) {
      if (roomId !== this.roomId) return;
      const items = await this.app.storedTimeline(roomId);
      if (roomId === this.roomId) this.timeline.mergeItems(items);
    }

    /**
     * Downloads history for this chat ({all:false}) or every chat ({all:true}).
     * auto: started on room entry; reports quietly in the toolbar and stops on room change.
     */
    async runBackfill(opts = {}) {
      // One job at a time. A background (auto) run yields to any new request; a manual run
      // (this chat / all chats) keeps going and new requests are ignored until it ends.
      if (this.backfillJob) {
        if (!this.backfillJob.auto) return;
        this.backfillAbort.abort();
        await this.backfillPromise;
      }
      this.backfillPromise = this.backfillBody(opts).catch(() => {});
      return this.backfillPromise;
    }

    async backfillBody({ all = false, auto = false }) {
      const startRoom = this.roomId;
      if (!startRoom) return;
      const ctrl = new AbortController();
      this.backfillAbort = ctrl;
      this.backfillJob = { auto, all };
      const rooms = all ? await this.app.allRoomIds(startRoom) : [startRoom];
      this.backfillAll.disabled = true;
      this.backfillCancel.hidden = false;
      this.progress.hidden = false;
      const say = (text) => { this.historyText.textContent = text; this.status.textContent = text; };
      let fetched = 0, done = 0, message = "", isError = false;
      try {
        for (const roomId of rooms) {
          if (ctrl.signal.aborted) throw new BRC.ApiError("Cancelled", "aborted");
          const label = all ? `Chat ${done + 1}/${rooms.length} · ` : "";
          let lastMerge = 0;
          const r = await this.app.backfill(roomId, {
            signal: ctrl.signal,
            mainTimeline: roomId === this.roomId ? this.timeline.items : undefined,
            onProgress: (p) => {
              // The main timeline is complete: show it now, while threads are still downloading.
              if (p.phase === "main-done") { if (roomId === this.roomId && p.grew) this.mergeStored(roomId); return; }
              say(p.phase === "threads" ? `Downloading threads · ${label}${p.threads}/${p.totalThreads}` : `Downloading history · ${label}${(fetched + p.fetched).toLocaleString()} messages…`);
              // Show older history as it arrives (every ~1,000 messages).
              if (roomId === this.roomId && p.pages - lastMerge >= 10) { lastMerge = p.pages; this.mergeStored(roomId); }
            },
          }, { reloadIndex: !all || done === rooms.length - 1 });
          fetched += r.fetched;
          done++;
          if (roomId === this.roomId && r.mainGrew) await this.mergeStored(roomId);
        }
        message = all ? `History downloaded for ${done} chats.` : "History complete.";
      } catch (e) {
        message = e.code === "aborted" ? "Download paused. It resumes where it stopped." : e.message;
        isError = e.code !== "aborted";
      } finally {
        if (this.backfillAbort === ctrl) {
          this.backfillAbort = null;
          this.backfillJob = null;
        }
        this.backfillAll.disabled = false;
        this.backfillCancel.hidden = true;
        this.progress.hidden = true;
      }
      if (this.roomId === startRoom) await this.updateHistoryStatus();
      this.historyText.textContent = message;
      this.historyText.classList.toggle("error", isError);
      // Quiet for routine auto runs; errors and manual runs get a toast.
      if (!auto || isError) this.toast(message);
      this.status.textContent = isError ? "History download failed" : auto && fetched ? "History up to date" : "";
      clearTimeout(this.statusTimer);
      if (!isError) this.statusTimer = setTimeout(() => { if (!this.backfillAbort) this.status.textContent = ""; }, 3000);
    }

    toast(text) {
      this.toastEl.textContent = text;
      this.toastEl.hidden = false;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => { this.toastEl.hidden = true; }, 4000);
    }
  }

  BRC.Overlay = Overlay;
})(globalThis.BRC || (globalThis.BRC = {}));
