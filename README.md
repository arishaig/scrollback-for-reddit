# Scrollback for Reddit

A Firefox + Chromium (Manifest V3) extension for `www.reddit.com/chat`. It
replaces Reddit's slow message list with a fast one, adds message search, and
keeps everything else native, including Reddit's composer: text, GIFs,
stickers, @mentions and uploads all keep working exactly as before.

## What you get

In a chat, the message area is replaced by the extension's timeline. A toolbar
across its top offers:

| | |
|---|---|
| **🔍 Search** (Ctrl/⌘+F) | Full-text search in this chat or across all chats, with filters (below). A result in the open chat scrolls to the message; a result in another chat opens that chat at the message. Pressing Ctrl/⌘+F again while you're in the search box opens the browser's own find bar. |
| **📅 Date** (Ctrl/⌘+Shift+D) | Calendar of the days that have messages. A date pill also shows where you are while scrolling; click it to open the calendar. |
| **🔗 Media** (tooltip: Links & media) (Ctrl/⌘+Shift+M) | Every photo, video, GIF, sticker, file and link in the chat. Filter by kind (multi-select chips with counts; links split into **Reddit links**, on reddit.com or redd.it, plus bare `r/name` mentions, which Reddit turns into links, and **Other links**) and by sender (**From**: Anyone / Not me / Me / each person). Photos and videos show as a thumbnail grid. Click an entry to jump to it. |
| **⤓ Export** (Ctrl/⌘+Shift+X) | Opening a chat downloads its full history automatically in the background. Older messages merge in without moving what you're reading, and progress shows in the toolbar. Later visits only fetch what's new. The download also fetches the replies of every thread (progress reads “Downloading threads”), and later visits re-fetch only threads that have grown. **Export this chat** saves every stored message (thread replies included) as **JSON** or **CSV**: time, sender, type, text, thread, media URL, links, subreddits and reactions. Deleted messages and blocked users are left out. In the CSV, cells that start with `=`, `+`, `-` or `@` get a leading `'` so spreadsheets don't run them as formulas. The popover also has **Download all chats**, so “All chats” search covers everything. |
| **Settings** (sliders icon) | **Notify me of new messages while this tab isn't focused** shows a desktop notification for each new message from someone else in the open chat, thread replies included (your own, blocked users and old messages are skipped). The browser asks for permission when you turn it on. **Show the message text** controls whether the notification includes the text. **Use my precise location** asks the browser for your position once and uses it for the sunrise/sunset bands in Analytics (otherwise they're estimated from your time zone); it's rounded to about 1 km, kept in this browser only and never sent anywhere. Settings are stored in this browser only. |
| **📊 Analytics** (Ctrl/⌘+Shift+A) | Charts for the open chat: activity over time stacked by kind (messages, photos, GIFs, videos, stickers, files, links), per person, a weekday × hour heatmap with **sunrise and sunset** marked above it (the earliest-to-latest times over the dates shown, estimated from your time zone's main city to within about 30 minutes, or exact if you enter a latitude/longitude; nothing is sent anywhere), a **Words** cloud of the most used words in text messages (links, mentions, emoji codes and common English words are left out unless you tick *Include common words*; Settings › *Merge stretched words*, off by default, counts stretched spellings such as “yeeees”, “aaaaahhhh” or “mmmmmm” with their normal word, or as one word when there isn't one. A list of *Fixed spellings* in the same setting, `mmm`, `ah`, `mhm`, `haha`, `hehe` and `lol` by default, pins a word: every stretch of its letters, such as `mm` or `mmmmmm`, counts as exactly that word, and so does a repeated syllable (`haha` takes `hahahahaha` and `ahaha`, `lol` takes `lolol`), and you can add your own, e.g. `hmm`), **Conversations** (a pause of 3 hours starts a new one: who starts them, typical reply time, messages in a row, turns per conversation; this card ignores the From and Kinds filters since it needs everyone's messages), **Message length & emoji** (words per message, length spread, most used emoji), reactions (most used, most received), and **Subreddits**: Reddit links ranked by subreddit, with links that have none (short links, images, profiles) counted separately. Filter by time range, granularity, kind and sender. **Messages / Turns** switches the activity chart and per-person bars to count turns (a run of messages from one person, ended by someone else's message) instead of messages. Click a day, week or month to jump there. A row of section pills under the filters jumps to each chart. The activity chart has a table view. Thread replies count like any other message. |
| **Reddit view** (Alt+Shift+R) | Switches to Reddit's own message list and back, for anything the extension doesn't render, such as system notices and moderation tools. |

**Keyboard shortcuts.** Hover a toolbar button to see its shortcut, or press
**Ctrl/⌘+/** for the full list. Esc closes the open panel and End jumps to the
newest message. While the chat page has focus, Ctrl/⌘+Shift+D, M, H and A
replace the browser's own shortcuts for those keys (bookmark all tabs, profile
or responsive mode, history, add-ons or tab search). Ctrl+Shift+R stays a hard
reload, which is why Reddit view uses Alt+Shift+R. In Firefox, Ctrl+Shift+M
opens Responsive Design Mode, a DevTools key the page may not be able to take
over; that hasn't been checked yet.

**In the timeline**
- Messages are Reddit's own message components, so everything matches Reddit
  chat: avatars and names, hovercards (View profile, Block user), rich text and
  mentions, link previews, images, GIFs and stickers, reactions (the native
  picker and chips), the message menu (reply in thread, copy link, report,
  delete, pin) and moderator tools (approve, remove, distinguish).
  - The extension draws a lightweight version first, so flinging stays at
    60 fps. Rows near the screen switch to Reddit's component within about
    0.3 s of you stopping.
  - If Reddit's component isn't available, the lightweight version stays. It
    has avatars, inline media, reactions, threads and its own actions.
- System messages follow Reddit's rules: membership changes and renames in group
  chats, and the persistent-messaging toggle.
- Whenever you're scrolled away from the newest message, a **Jump to latest ↓**
  pill appears. It becomes "N new messages ↓" if messages arrive meanwhile.
  **End** also jumps there.
- Your own messages appear the moment you press Enter, faded with "Sending…",
  and are replaced by the real message when Reddit confirms it. Other people's
  messages arrive within about a second, through Reddit's own sync.
- Messages are filtered the way Reddit filters them:
  - blocked users are hidden
  - content moderators removed is hidden
  - deleted messages are hidden
  - messages Reddit's classifier collapses stay collapsed (in the lightweight
    view, until you click **Show**)

**Search syntax**

| syntax | meaning |
|---|---|
| `pizza friday` | both words, as substrings; case- and accent-insensitive |
| `"cat"` | whole word only (`"cat"` skips "category"); `"on friday"` is an exact phrase |
| `-pineapple` | exclude |
| `from:alice` / `-from:bot` | sender |
| `after:2024-06` `before:2025` `on:2024-06-15` | dates (local time) |
| `has:link` `has:photo` `has:gif` `has:video` `has:sticker` `has:file` | message kinds (`has:image` = photo or GIF; `has:media` = any) |
| `from:me` / `-from:me` | sent by you / by anyone else |
| `is:thread` | thread replies |
| `in:here` | current chat, even when "All chats" is selected |

On pages without an open chat (the chat home), a **Search chat** tab on the
right edge offers all-chats search.

## Install (development)

`npm run package` builds, from `manifest.json` (the Chrome/Chromium manifest):
- `dist/scrollback-for-reddit-<version>-chrome.zip`: store-ready.
- `dist/scrollback-for-reddit-<version>-firefox.zip`: store-ready, with background
  scripts instead of a service worker, the gecko ID, and a data-collection
  declaration (`none`).
- `dist/firefox/`: the same Firefox build, unpacked, for development.

- **Chromium/Chrome:** go to `chrome://extensions`, turn on Developer mode,
  click **Load unpacked**, and select the project folder.
- **Firefox (140+):** go to `about:debugging#/runtime/this-firefox`, click
  **Load Temporary Add-on**, and select `dist/firefox/manifest.json` (run
  `npm run package` first).
  - Firefox treats MV3 host permissions as opt-in. Open the Extensions menu →
    Scrollback for Reddit, and allow it on `www.reddit.com` and
    `matrix.redditspace.com`.

## How it works

See [docs/FINDINGS.md](docs/FINDINGS.md) for the reverse-engineered details.

**Placement**
- The extension's layer sits inside Reddit's room view, right after its
  message list (`rs-timeline`).
- Reddit's composer, popups, header and room list stay native and on top.
- The native list is hidden with `visibility: hidden`, not removed. Reddit
  keeps sending read receipts and tracking unread state.
- `src/content/mount.js` is the only file that knows Reddit's tag names. If
  it doesn't recognize the page, the layer hides and Reddit's UI shows as
  usual.

**Live updates**
- Reddit's own sync writes new messages, and in-place updates (reactions,
  thread counts, deletions), into its IndexedDB cache.
- The extension tails that cache **read-only**: every 1.5 s, and every 300 ms
  just after you send something. There is no second sync connection.

**Actions**
- Reactions and deletes are single Matrix API calls, made with your existing
  chat session token (localStorage `chat:access-token`). They go only to
  `matrix.redditspace.com`.
- Sending messages, GIFs, stickers and thread replies always goes through
  Reddit's own composer.

**Navigation**
- The chat app routes in memory, so the extension asks Reddit's router
  directly: `src/page/bridge.js` runs in the page's JS world and accepts only
  in-app room/event/thread paths.

**Icons**
- The extension ships only original artwork: simple outline icons and a
  calendar.
- At runtime it switches to Reddit chat's own icons, so the UI matches the
  native one:
  1. The content script collects the `redditstatic.com` bundle URLs the chat
     page already loaded.
  2. The background script fetches them (normally straight from the HTTP
     cache) and extracts the named icons.
  3. The content script sanitizes them (allowlisted SVG elements and
     attributes only) and caches them in localStorage for a week.
- If that fails, for example because Reddit changes its bundles, the original
  icons stay.

## What it does with your data

- Reads Reddit's local chat cache (IndexedDB `reddit-chat-store`) using
  **read-only** transactions.
  - It only opens that database once the browser confirms it exists, so it
    never creates or upgrades it.
  - It closes the connection after every read.
- Keeps its own index in a separate IndexedDB database, `scrollback-for-reddit`,
  on the reddit.com origin. **Reset** in the panel deletes it. Clearing
  reddit.com site data also removes it.
- Network requests go only to Reddit:
  - `www.redditstatic.com`: re-reading Reddit's own chat scripts for its
    icons, usually from the browser cache
  - `matrix.redditspace.com`, for:
    - history downloads (GET)
    - reactions and deletes, only when you click them
    - media thumbnails (unauthenticated, served from Reddit's CDN)
- No analytics or remote code.

## Development

```sh
npm install
npm test            # unit tests (synthetic data, fake-indexeddb)
npm run test:e2e    # overlay end-to-end in headless Chromium against the synthetic fixture
python3 tests/fixture/server.py 8765   # then open http://127.0.0.1:8765/chat/room/!fixture%3Areddit.com
```

The fixture (`tests/fixture/chat.html`) contains:
- fake `rs-app` / `rs-room` / `rs-timeline` / `rs-thread` / composer elements
  and an `rs-history` router
- a seeded fake `reddit-chat-store`
- an in-page mock homeserver

All of it is synthetic.

## Status

**Verified on a real account** (Chromium, in a dedicated test chat). The
content scripts were injected into a CDP isolated world, the same kind of
sandbox extensions use:
- mounting and exact alignment
- inline GIF
- reactions on and off, reconciled through Reddit's sync
- a message sent with Reddit's composer appears in the layer in about 650 ms
- deleting your own message
- the thread hand-off and return
- Reddit's popups render above the layer: the GIF picker, the room settings
  panel, the room-list filter
- history download

**Verified with the unpacked extension** (Chromium 154, loaded with
`--load-extension`, test chat, 2026-10-14):
- The content scripts load and the layer mounts over the timeline.
- The page-world bridge, as loaded by the browser, upgrades rows to Reddit's own
  message element (`data-native="ready"`), including its hover bar.
- Dark theme: Reddit's hover bar inside the layer is readable after the
  `color-scheme` fix. This was checked by applying the same property live on
  the running page, before reloading the edited extension.
- Rows upgrade to Reddit's element on a fresh page load. Before this fix they
  stayed lightweight until you scrolled or switched views.
- Reddit's reaction picker, both the quick row and the full grid, opens above
  the last messages instead of under the composer.
- The background matches Reddit's own view (`rs-app`'s colour, read live).
- Analytics, its tooltips and the toolbar tooltips render in the test chat.

**Tested by hand** (2026-10-14): a real chat of about 60,000 messages,
roughly 20,000 a month over 3 months.
- Once the history was downloaded, scrolling stayed fast with no loading
  pauses, and jumps to messages worked.
- The first full history download of the chat took a while. Later visits only
  fetch what's new.

**Not yet verified:**
- **Shortcuts on a real keyboard.** The tests inject keys straight into the
  page, which skips the browser's own shortcut handling. Whether Chrome or
  Firefox lets the page take over Ctrl/⌘+Shift+D, M, H and A still needs a
  check by hand in each browser.
- **CORS from a real content script** for history, reactions and deletes.
  The earlier action tests used CDP's universal-access isolated world, which
  can relax cross-origin checks, and the unpacked run above didn't exercise
  them.
- **The light theme** of the layer, and the mixed case (Reddit's theme
  differs from the OS setting).
- **Firefox.** `web-ext lint` passes with 0 errors and 0 warnings. It has been
  used by hand, where it got slow over long sessions. The cause (a listener
  leak, fixed 2026-11-03) was found and verified in Chromium. The fix ran in
  Firefox (with the extension installed) only on the synthetic fixture, not yet
  on a real chat.
- **Debugging.** Settings › **Debugging**, then reload the page. The console
  then shows:
  - each live update check's time and row counts
  - once a minute, the page bridge's listener bookkeeping (in a healthy long
    session the chat client's listener total stays roughly flat), DOM sizes
    (our rows, hosted Reddit elements, Reddit's hidden list) and the last
    minute's responsiveness: main-thread stalls over 50 ms, time spent creating
    Reddit's message elements, and the slowest input
  - right away, any main-thread stall of 250 ms or more and any key press or
    click that took 200 ms or more to paint (Event Timing, where supported)
  - every line carries `@<seconds since page load>`
  - on hovering a message: whether the pointer reaches Reddit's message
    element, whether its `mouseenter` fired, how many hover-bar buttons it drew,
    and which element is topmost under the pointer
  - page errors, marked if they happened while the bridge was tracking listeners

  Only numbers, tag names, states and code error messages are logged, never
  message text. The sub-option **Turn off the leak fix** (also applied on
  reload) shows whether that fix is what breaks something. Turning Debugging
  off clears both.
- **Read receipts.** Only a proxy was checked: Reddit's hidden list stays laid
  out and stuck to the bottom. No receipt was observed while a message
  arrived from the other side.
- **Large real chats, by the numbers.** Frame rate and long tasks were
  measured only on synthetic data (60 fps, no long tasks). Real-chat use is
  covered under "Tested by hand" above, without measurements.

**Known limitations**
- History download fetches the main timeline, then every thread's replies
  (`/events?parent=<root seq>`, as Reddit's own thread view does). Confirmed
  against the live API only for the request being accepted (a root with no
  replies returns an empty page); a thread with replies hasn't been fetched live yet.
- Messages from users you block, and chats you leave, are deleted from
  Reddit's cache rather than redacted. They stay in this extension's index
  until **Reset**. The timeline hides them.
- Only per-image NSFW flags blur media. Reddit's room-level NSFW gate (the
  confirmation dialog) is still Reddit's own, and isn't re-checked by the
  layer.
- A deleted message that is the root of a thread with replies is hidden.
  Reddit shows a "deleted" placeholder there.
- Search results, Links & media and the date pill use the extension's own
  rendering.
- GIFs and photos are told apart by file type. Reddit stores GIPHY GIFs exactly
  like uploaded images, with no GIPHY marker, so a GIF *file* someone uploads
  also counts as a GIF. Photos (JPEG, PNG, WebP…) never include GIPHY content.
