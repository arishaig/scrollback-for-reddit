# Scrollback for Reddit

Fast timeline, full-text search, date navigation and media browsing for Reddit
chat, in Firefox and Chromium.

> **Unofficial.** Not affiliated with or endorsed by Reddit.

It works on `www.reddit.com/chat`. It replaces Reddit's message list with a
faster one and leaves everything else native: the composer (text, GIFs,
stickers, @mentions, uploads), the header, the room list and all popups.

## Features

A toolbar across the top of the timeline offers:

| | |
|---|---|
| **Search** | Full-text search in this chat or across all chats, with filters (see [Search syntax](#search-syntax)). A result opens its chat at that message. |
| **Date** | A calendar of the days that have messages. A date pill shows where you are while scrolling; click it to open the calendar. |
| **Links & media** | Every photo, video, GIF, sticker, file and link in the chat. Filter by kind and by sender; photos and videos show as a thumbnail grid. Click an entry to jump to it. |
| **Export** | Downloads the chat's full history in the background (thread replies included), then saves it as **JSON** or **CSV**. **Download all chats** makes "All chats" search cover everything. |
| **Analytics** | Charts for the open chat; see [Analytics](#analytics). |
| **Settings** | Desktop notifications for new messages while the tab isn't focused, optional precise location for the Analytics sun bands, and the Analytics word options. All stored in this browser only. |
| **Reddit view** | Switches to Reddit's own message list and back, for anything the extension doesn't render, such as system notices and moderation tools. |

**In the timeline**
- Messages are Reddit's own message components, so avatars, hovercards, rich
  text, link previews, reactions, the message menu (reply in thread, copy link,
  report, delete, pin) and moderator tools all match Reddit chat. A lightweight
  version is drawn first so fast scrolling stays smooth.
- A **Jump to latest** pill appears whenever you're scrolled away from the
  newest message, and counts new messages as they arrive.
- Your own messages appear the moment you press Enter and are replaced by the
  real message when Reddit confirms it. Other people's arrive within about a
  second.
- Blocked users, removed messages and deleted messages are hidden the way
  Reddit hides them, and messages Reddit collapses stay collapsed.

### Analytics

- **Activity over time**, stacked by kind (messages, photos, GIFs, videos,
  stickers, files, links), with a table view. Switch between counting
  messages and counting turns.
- **Per person**, and a **weekday × hour heatmap** with sunrise and sunset
  marked above it. Times are estimated from your time zone's main city (within
  about 30 minutes), or exact if you enter a latitude and longitude.
- **Words**: the most used words in text messages, with common English words
  left out unless you include them. Optionally, stretched spellings such as
  "yeeees" count as the normal word.
- **Conversations**: who starts them, typical reply time, and messages and
  turns per conversation. A pause of 3 hours starts a new one.
- **Message length and emoji**, and **reactions** (most used, most received).
- **Subreddits**: Reddit links ranked by subreddit.
- Filter by time range, granularity, kind and sender. Click a day, week or
  month to jump there.

### Search syntax

| syntax | meaning |
|---|---|
| `pizza friday` | both words, as substrings; case- and accent-insensitive |
| `"cat"` | whole word only (`"cat"` skips "category"); `"on friday"` is an exact phrase |
| `-pineapple` | exclude |
| `from:alice` / `-from:bot` | sender |
| `from:me` / `-from:me` | sent by you / by anyone else |
| `after:2024-06` `before:2025` `on:2024-06-15` | dates (local time) |
| `has:link` `has:photo` `has:gif` `has:video` `has:sticker` `has:file` | message kinds (`has:image` = photo or GIF; `has:media` = any) |
| `is:thread` | thread replies |
| `in:here` | current chat, even when "All chats" is selected |

On pages without an open chat (the chat home), a **Search chat** tab on the
right edge offers all-chats search.

### Keyboard shortcuts

Hover a toolbar button to see its shortcut, or press **Ctrl/⌘+/** for the full
list.

| | |
|---|---|
| Search | Ctrl/⌘+F |
| Jump to date | Ctrl/⌘+Shift+D |
| Links & media | Ctrl/⌘+Shift+M |
| Export | Ctrl/⌘+Shift+X |
| Analytics | Ctrl/⌘+Shift+A |
| Reddit view | Alt+Shift+R |
| Close the open panel / jump to newest | Esc / End |

While the chat page has focus, these replace the browser's own shortcuts for
the same keys. Ctrl+Shift+R is left alone as a hard reload, which is why
Reddit view uses Alt+Shift+R. Pressing Ctrl/⌘+F again inside the search box
opens the browser's own find bar.

## Install

Store listings are planned. Until then, build and load it yourself:

```sh
npm run package
```

See [BUILD.md](BUILD.md) for details. This writes `dist/scrollback-for-reddit-<version>-chrome.zip`,
`dist/scrollback-for-reddit-<version>-firefox.zip` and an unpacked
`dist/firefox/`.

- **Chromium/Chrome:** go to `chrome://extensions`, turn on Developer mode,
  click **Load unpacked**, and select the project folder.
- **Firefox (140+):** go to `about:debugging#/runtime/this-firefox`, click
  **Load Temporary Add-on**, and select `dist/firefox/manifest.json`.
  Firefox treats host permissions as opt-in: open the Extensions menu →
  Scrollback for Reddit, and allow it on `www.reddit.com` and
  `matrix.redditspace.com`.

## Privacy and data

See [PRIVACY.md](PRIVACY.md). In short:

- **Nothing leaves your browser** except requests to Reddit itself. There are
  no analytics, accounts or remote code.
- It **reads Reddit's local chat cache** (IndexedDB `reddit-chat-store`) with
  read-only transactions. It never creates, upgrades or writes to it.
- New messages come from that same cache, read every second or so. There is
  no second sync connection.
- It keeps **its own index** in a separate IndexedDB database,
  `scrollback-for-reddit`, on the reddit.com origin. **Reset** on the Search
  chat tab deletes it, and so does clearing reddit.com site data.
- **Network requests** go only to Reddit:
  - `matrix.redditspace.com`: history downloads, and reactions and deletes
    when you click them. These use your existing chat session token.
  - `www.redditstatic.com`: Reddit's own scripts, to borrow its icons. The
    SVGs are sanitized, cached for a week, and original icons are the fallback.
- Sending messages, GIFs, stickers and thread replies always goes through
  Reddit's own composer.

How it works inside is in [docs/FINDINGS.md](docs/FINDINGS.md) and
[AGENTS.md](AGENTS.md).

## Troubleshooting

Turn on Settings › **Debugging** and reload the page. The console then shows
timing, row counts and listener bookkeeping for the extension. It logs only
numbers, tag names, states and error messages, never message text. The
sub-option **Turn off the leak fix** helps tell whether that fix is behind a
problem. Turning Debugging off clears both.

## Known limitations

- History download fetches the main timeline, then every thread's replies, as
  Reddit's own thread view does. Later visits only fetch what's new.
- Messages from users you block, and chats you leave, are deleted from
  Reddit's cache rather than redacted. They stay in this extension's index
  until **Reset**, but the timeline hides them.
- Only per-image NSFW flags blur media. Reddit's room-level NSFW confirmation
  is still Reddit's own.
- A deleted message that is the root of a thread with replies is hidden;
  Reddit shows a "deleted" placeholder there.
- Search results, Links & media and the date pill use the extension's own
  rendering.
- GIFs and photos are told apart by file type. Reddit stores GIPHY GIFs just
  like uploaded images, so an uploaded GIF *file* also counts as a GIF.
- It depends on Reddit's current chat internals and may need updates when
  Reddit changes them. If it doesn't recognize the page, it steps aside and
  Reddit's own UI shows.

## Development

```sh
npm install
npm test            # unit tests (synthetic data, fake-indexeddb)
npm run test:e2e    # end-to-end in headless Chromium against a synthetic fixture
python3 tests/fixture/server.py 8765   # then open http://127.0.0.1:8765/chat/room/!fixture%3Areddit.com
```

The fixture in `tests/fixture/` fakes Reddit's `rs-*` elements, its chat cache
and a homeserver. All of it is synthetic. Contributor notes are in
[AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE)
