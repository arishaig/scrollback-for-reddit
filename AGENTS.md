# Scrollback for Reddit: context for AI coding agents and contributors

A single MV3 extension for Firefox and Chromium. It mounts a fast message timeline
with search, date navigation, and links & media over `www.reddit.com/chat`. Reddit's
composer, header, room list and popups stay native.

- **What it does:** `README.md` covers features, install, the data policy and
  verification status.
- **How Reddit chat works inside:** `docs/FINDINGS.md`, reverse-engineered 2026-10-14.
  Read it before touching anything that talks to Reddit: the IndexedDB cache, the
  `/events` history API, reactions, threads, redactions, the shadow-DOM structure,
  routing, and how `rs-timeline-event` is hosted.

`dist/` is build output from `npm run package`.

The project was renamed from "Better Reddit Chat" to "Scrollback for Reddit". Internal identifiers keep the old name on purpose (the `better-reddit-chat` IndexedDB, `better-reddit-chat-overlay` element id, the `BRC` namespace and `brc-*` tags), so existing data and code keep working.

## Hard rules

- **Privacy:** never view chat content or send anything in Reddit chat, except in
  a dedicated test room between two accounts you control (set its room ID, which
  looks like `!<id>:reddit.com`, in your own local notes).
  - Check the room ID **before** any capture or action that reads content.
  - The browser often restores some other room on launch. Navigate to the test room
    first.
  - Clip screenshots to the chat column (CSS `x:300, y:44, w:720, h:780` at a
    typical 1018×910 window). **Never** take a full-page screenshot, because the room list
    shows other chats.
  - Outside the test room, only code, URLs, request metadata, value-free shapes and
    tag names or positions are fine.
- **Reddit's database `reddit-chat-store`:** read-only transactions only. Never create
  or upgrade it, and close after every read. The app *deletes* the DB when it hits
  IndexedDB errors. See `src/lib/reddit-store.js`.
- **Cross-browser:** no Chrome-only APIs without a fallback. `manifest.json` is the
  Chrome manifest, and `scripts/package.sh` derives the Firefox one, which uses
  background scripts instead of a service worker and adds the gecko settings.
- Ship no Reddit artwork. Icons are extracted from Reddit's own bundles at runtime
  (`src/background.js`, `src/content/views/icons.js`), with original outline icons
  as the fallback.

## Architecture

There are no modules and no bundler. Every file is an IIFE that hangs its exports on
the global `BRC` namespace. The content-script load order is the `js` list in
`manifest.json`, so a new file must be added there in dependency order. Files under
`src/lib/` also do `module.exports = BRC` so the Node tests can `require` them
(`tests/helpers.js`).

| layer | files | role |
|---|---|---|
| pure logic | `lib/text.js`, `lib/events.js`, `lib/timeline.js`, `lib/analytics.js`, `lib/sun.js`, `lib/tz-coords.js`, `lib/snoomoji.js`, `lib/export.js` | folding and query parsing; raw event → index record; day index, calendar and link extraction (`findLinks` is the one link finder for rendering, search `has:link`, Links & media and Analytics: URLs plus bare `r/name` mentions, Reddit hosts flagged, subreddit read from `/r/<name>`); analytics aggregation (kinds over time, per sender, weekday × hour, reactions); sunrise/sunset (NOAA approximation) and the daylight window in local hours; time zone → city coordinates, **generated** by `scripts/gen-tz-coords.mjs` from the OS tz database (don't hand-edit); allowed reaction keys; JSON/CSV export records (the History popover saves them with a Blob + `<a download>` from the content script, verified in Chromium) |
| storage | `lib/db.js` | the extension's own IndexedDB `better-reddit-chat`: messages, raw event JSON, users, rooms |
| Reddit cache | `lib/reddit-store.js` | read-only reader of `reddit-chat-store` |
| network | `lib/matrix-api.js` | history `/events`, reactions, redactions, using the app's token from localStorage `chat:access-token` |
| pipelines | `lib/ingest.js`, `lib/live.js`, `lib/search.js` | cache/backfill → index; tails Reddit's cache every 1.5 s (300 ms for 5 s after a send, the first fast poll delayed so it doesn't block Reddit's own write) for new rows *and* in-place redeliveries, with a full re-read at most every 30 s (time-based) and signatures seeded from the room-open read; linear-scan search |
| page integration | `content/mount.js` | **the only file that knows Reddit's tag names**: `RoomTracker` polls for `rs-app` › `rs-room` › `rs-timeline` and reports `{ok, roomId, rect, timeline}`, or `ok:false` so the layer steps aside |
| UI | `content/overlay.js` | the room overlay `<brc-overlay>`, with toolbar, drawers, popovers, the Analytics panel and enhanced/native mode; also the `SHORTCUTS` table (`BRC.shortcuts`), which drives the key handler in `main.js`, the toolbar tooltips and the Ctrl+/ list |
| | `content/panel.js` | the fallback "Search chat" tab on pages with no room open |
| | `content/views/dom.js` | shared CSS and theme tokens, `el()`, rich text, the virtual list |
| | `content/views/timeline-view.js`, `search-view.js`, `media-view.js`, `analytics-view.js` | `analytics-view.js` draws its charts as hand-built SVG/HTML (no chart library, since content scripts can't load remote code), with the dataviz reference palette validated for Reddit's dark `#080808` and a white surface |
| | `content/main.js` | wiring; `app` facade passed to views |
| page world | `page/bridge.js` (`"world": "MAIN"`) | `brc:navigate` → `<rs-history>.navigate()` (the app routes in memory, so URL changes do nothing); fills `<brc-native data-raw>` slots with Reddit's real `rs-timeline-event`; re-dispatches its events on `rs-timeline` |
| background | `background.js` | fetches `redditstatic.com` bundles and extracts icon SVGs (sanitized in the content script) |

### Placement and stacking

- `<brc-overlay>` (`display: contents`, open shadow root) is inserted into
  `rs-room`'s shadow root **right after `rs-timeline`**. That puts it above the room
  containers and below the composer and its popups.
- The native list is hidden with `visibility: hidden` on
  `rs-virtual-scroll-dynamic`, never on `rs-timeline` itself. Reddit keeps sending
  read receipts, and its delete dialog, which lives inside `rs-timeline`, still shows.
- `rs-app` has `container-type`, so `position: fixed` inside it is relative to that
  container. `overlay.layout()` measures where it landed and corrects for the offset.

### Thread replies

- The timeline (and so Links & media, Analytics, date navigation) holds **main-timeline messages
  only** (`timelineOf` in `main.js`). Thread replies are indexed (search, export, notifications) but
  not drawn inline: the root shows an "N replies" button that opens Reddit's thread view, and a
  search hit on a reply opens that thread (`overlay.pick`). They were once interleaved by time and
  looked like top-level messages.

### Two-tier rows

- The timeline first draws a lightweight row of our own (avatar, meta, body,
  reactions, our `.actions-bar`).
- Rows near the viewport are later upgraded: the row gets a `<brc-native>` slot that
  the bridge fills with Reddit's own `rs-timeline-event`. After that, the hover bar,
  menus, picker and hovercards on screen are **Reddit's**, rendered inside our shadow
  tree and inheriting our host's styles.
- If the bridge or the client isn't available, the light row stays.
- Every light row is queued for upgrade, even before the bridge reports ready;
  `pumpNative` waits for it. Gating the *queueing* on readiness left rows light
  after a fresh page load, because the first render beats the bridge's 500 ms check.
- Reddit's menu flips its reaction picker upward only when
  `rs-timeline-event.offsetTop` is large (its position in Reddit's list). Hosted
  in our row, `offsetTop` would be about 0, so the picker would drop down under
  the composer. `bridge.js` gives each hosted element an own `offsetTop` getter
  that returns its position in the visible scroller. If Reddit changes that
  check, look there first.
- Hosted `rs-timeline-event` must be `display: block` (`dom.js`). It defaults to inline in our
  rows, and Firefox resolves its absolutely positioned hover bar (`right: …`) against an inline
  split around block content as a zero-width box at the line start: the bar landed at x≈148–276,
  under the room list, so it looked like it never appeared. Chromium doesn't care. Found with
  Settings › Debugging (`hover bar drawn` log, `topmostAtBarCentre`).
- **Reddit's element leaks listeners.** On connect it synchronously adds listeners to the Matrix
  client, the room and its event object (the room's live one, shared by every element showing
  that message). On disconnect it leaves some behind (a client `"event"` listener, the event's
  `Event.replaced` / `Event.relationsCreated`). Each one keeps the detached element alive
  (~0.17 MB). We re-create elements on every scroll re-render and every reaction or redelivery
  redraw, so hours of active chat piled up thousands of them (measured 2026-11-03: heap 21 → 102
  MB after 2,000 re-creations).
  - `bridge.js` `connectTracked` patches `addEventListener` **as an own property on just those
    three instances** during our synchronous `replaceChildren`, records what's added, and
    `sweepListeners` (500 ms attach loop) removes exactly those once the element is detached.
    Checked live: these are per-element closures, never shared between elements or reused on
    re-connect; heap stays flat, every detached element is collected, the hover bar still works.
  - **Don't patch `EventTarget.prototype` globally** for this. A first version did; it also
    intercepted Reddit's DOM listeners (hover) and window ones, and in Firefox the hover bar
    stopped appearing and "Permission denied to access property 'apply'" errors showed up.
  - `client.getEventMapper()` returns the room's live event for a known id, so a "fresh" event
    doesn't avoid the sharing.
  - Moving our host re-connects every hosted element, which leaks again. `overlay.attach`
    brackets the move with `brc:host-move-start` and `brc:host-move-end` (synchronous DOM events,
    so they cross worlds). The bridge records the move the same way and releases what earlier
    connects left behind, keeping any function that was re-added. Verified live: 50 moves leave
    the client registry at its baseline.
  - The e2e fixture's fake element leaks onto its (fake) event the same way, and test 17 guards
    both paths.
- Full reads of our own store (`getMessages`, `index.load`) cost 0.3–0.7 s at 60k messages.
  Avoid them on hot paths: room counts come from the in-memory index, and a history run that
  brought nothing new (`r.grew`) skips the index reload and the timeline merge.

## Theming gotchas (learned the hard way)

- The `:host { all: initial }` in `dom.js` resets **`color-scheme`**.
  - Reddit's native buttons have no explicit text color and fall back to the UA's
    `buttontext`, which is black in the light scheme.
  - Without `color-scheme: dark` on our host, Reddit's hover-bar icons render black
    on black.
  - `dom.js` now sets `color-scheme` alongside the tokens. Keep it whenever the
    tokens change.
- Our tokens must follow **Reddit's theme**, not only the OS:
  - `overlay.syncTheme()` walks up from `rs-timeline` to the first opaque
    background, which is `rs-app` (`#080808` in dark mode, not
    `--color-neutral-background` `#0E1113`). It sets that as `--page-bg` on the host
    (used by `.overlay`, `.toolbar` and the Analytics panel), and sets
    `data-scheme="dark|light"` from it. `--bg` stays for raised surfaces.
  - The CSS uses `:host([data-scheme=…])`. The `prefers-color-scheme` media query is
    only the fallback before the first layout.
  - The panel host (`panel.js`) still follows the OS only.
- Reddit theme tokens such as `--color-neutral-*` and `--color-tone-*` inherit into
  our shadow tree, because the host sits inside `rs-room`'s shadow root.

## Testing

```sh
npm test            # Node unit tests over src/lib (fake-indexeddb, synthetic data)
npm run test:e2e    # headless Chromium on port 9333 against tests/fixture (synthetic)
```

- The fixture (`tests/fixture/chat.html` plus `server.py`) fakes `rs-*` elements, a
  seeded `reddit-chat-store` and a mock homeserver.
- Its fake `rs-timeline-event` does **not** reproduce Reddit's styling, hover bar or
  reaction picker. Visual bugs in native rows need the real page.
- The fixture loads the content scripts from `manifest.json`, so a new file only
  needs adding there (and to `tests/helpers.js` if it's under `src/lib/`).
- Shortcuts are tested with `Input.dispatchKeyEvent`, which goes straight to the page
  and skips the browser's own shortcut handling. Whether Chrome or Firefox lets the
  page take over a key needs a check by hand.

### Live testing on real Reddit (test room only)

- Launch a logged-in test profile with the unpacked extension:
  ```sh
  chromium --remote-debugging-port=9222 --user-data-dir=$HOME/.cache/brc-test-profile \
    --load-extension=$PWD --disable-features=DisableLoadExtensionCommandLineSwitch https://www.reddit.com/chat
  ```
  This proved that the unpacked extension loads and mounts, and that native upgrade
  reaches `data-native="ready"`, on 2026-10-14.
- Drive it with `tests/e2e/cdp.mjs`, for example `connect(9222, "reddit.com/chat")`.
- `Page.navigate` to `/chat/room/<encoded test room id>` first.
- Content scripts run in an isolated world, so `BRC` is `undefined` from
  `Runtime.evaluate`. Reach our UI through the DOM instead: find `brc-overlay` by
  recursing open shadow roots and use its `.shadowRoot`.
- `devicePixelRatio` varies by display. CDP mouse and clip coordinates are CSS px, which is
  what `getBoundingClientRect` returns.
- To find what is actually under the pointer, walk `root.elementFromPoint`
  through the shadow roots. `document.elementFromPoint` stops at `rs-app`.
- Hovering an upgraded row shows **Reddit's** bar, not our `.actions-bar`.
- Your everyday browser (default profile, no debug port) may be running alongside.
  It's separate, so don't touch it.
- After code changes, restart the test browser. The extension's service worker is
  usually idle, so `chrome.runtime.reload()` over CDP isn't reachable. Kill only the
  test instance, found with `pgrep -of "chromium.*brc-test-profile"`, and
  relaunch it straight into the test room URL.
  - **Wait until the old process has exited first.** Otherwise the new launch hands
    off to the old instance and you keep testing stale code. Check with
    `ps -o lstart= -p <pid>`, or check for a newly added `BRC.*` key in the
    extension's isolated world. Use `Runtime.enable` and pick the
    `executionContextCreated` context named "Scrollback for Reddit"; `BRC` is
    reachable there.
- If the test window is covered by other windows, Chromium stops firing
  `requestAnimationFrame` even though `visibilityState` is "visible". The native upgrade (pumped
  from rAF) then stalls with rows queued. That's the environment, not a regression. To exercise
  the bridge anyway, append `<brc-native data-raw>` slots yourself: its MutationObserver renders
  them without rAF.
- Popups animate in, so wait about 1.5 s before a screenshot. Earlier captures can
  look half-drawn. To check a CSS fix live before reloading, apply it as an
  inline style on the host.

## Status and open items

See README "Status".

- Firefox is lint-clean but hasn't been run.
- Read receipts are only checked via a proxy.
- Large real chats (tens of thousands of messages) were tested by hand. After the
  history download, scrolling was fast with no loading pauses and jumps worked. The
  first full download is the slow part. Frame rate and long tasks were measured only
  on synthetic data.
- History download fetches thread replies too (`backfillThreads`, `parent=<root seq>`, per-root `room.threadSync`). Request shape is from Reddit's bundle; only the empty-thread response has been seen live.
