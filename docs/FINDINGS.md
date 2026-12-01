# Reddit Chat internals (reverse-engineered 2026-10-14)

Sources: the five `www.redditstatic.com/js/concat` ES-module bundles loaded on
`https://www.reddit.com/chat/…`, captured from a logged-in Chromium tab with
`Debugger.getScriptSource` (code only, no chat content). All offsets are into
the largest bundle (≈2.4 MB, the chat app). REA static analysis:
`ev_4744839f…` (the semantic graph was truncated at 20k nodes/file, so most
specific facts below come from targeted source reads). Everything here is
**static**: no runtime request was observed. Minified identifiers change
between deploys, so the extension must not depend on them.

## Stack
- Lit web components named `rs-*` (`rs-timeline`, `rs-timeline-event`,
  `rs-virtual-scroll`, `rs-virtual-scroll-dynamic`, `rs-thread-timeline`, …),
  rendered in shadow roots.
- Reddit's `chat-sdk` (`sdkName = "chat-sdk"`) is a fork of matrix-js-sdk.
  Homeserver: `https://matrix.redditspace.com`, prefix `/_matrix/client/v3`.

## Search: there is none
- Message search is absent: no `search_categories` and no `/search` room-event
  call. The only `/search` calls are `POST /user_directory/search` and GIPHY.
- The only search UI strings are user search, "Search GIPHY" and its clear
  button.
- So message search has to be built entirely by the extension.

## Auth (verified at runtime 2026-10-14, presence/shape only)
- The auth client (`FM`) keeps the Matrix access token in localStorage
  **`chat:access-token`** as `{token: string, expires: number}`.
  - It refreshes the token via `POST {tokenRefreshUrl}` with an `x-csrftoken`
    header, at 90% of its lifetime, and syncs it across tabs through `storage`
    events.
- `chat:matrix-access-token` and `chat:matrix-user-id` are written by a
  separate `storeAuthData` path. They were **absent** in the live session.
- `rs-matrix-client` supports a `cookie-auth` attribute
  (`useCookieAuth` → `credentials: "include"`, no Authorization header).
  - It is **not set** in the live session, so requests use
    `Authorization: Bearer <token>` with `credentials: "omit"`.

## History API (Reddit-specific, not standard Matrix `/messages`)
`client.createEventsRequest(q)` →
`GET /_matrix/client/v3/rooms/{roomId}/events` with query parameters:

| param | meaning |
|---|---|
| `dir` | `b` / `f` |
| `seq` | comma-joined anchor seq_id(s) |
| `event_id` | anchor event (used for jump-to-event) |
| `before`, `after` | event counts around the anchor |
| `include` | `timeline,state` |
| `scope`, `parent` | thread scoping; `""` for the main timeline |
| `peek` | `y`/`n` |

- The response has the shape `{events: [...], state: [...]}`. Events carry a
  Reddit `seq_id` string, parsed by `ap()` into `{scope, parent_id, seq_id}`.
- Max per request: `MAX_EVENTS_PER_REQUEST = 100`.

## Local cache: the IndexedDB `reddit-chat-store` (version 1)
| store | keyPath | indexes |
|---|---|---|
| `sync` | (out-of-line) | |
| `account_data` | `[room_id, event_type]` | `account_data@room_id` |
| `rooms` | `room_id` | `rooms@membership`, `rooms@membership\|updated_at` |
| `room_state` | `[room_id, event_type, state_key]` | `room_state@room_id` |
| `room_timeline` | `[room_id, scope, parent_id, seq_id]` | `room_timeline@room_id\|scope\|parent_id\|seq_id` (unique), `room_timeline@room_id`, `room_timeline@sender_id` |

- Each `room_timeline` row is `{room_id, scope, parent_id, seq_id (number),
  sender_id, content: <raw Matrix event incl. seq_id>}`.
- Every `/events` response is upserted here (`storeRoomData`).
- Any IndexedDB failure falls back to a `MemoryStore` and **deletes the DB**
  ("degrading"). Our code must never cause errors or blocked upgrades on this
  DB: read-only transactions only, and close the connection on
  `versionchange`.
- Other DBs: `matrix-js-sdk:reddit-chat-sync`, `app-logs`.

## History pagination flow
1. `rs-timeline.loadMore(count=pageSize=100, dir)` runs when the virtual
   scroller reports `!hasEnoughItemsOnTop` and `timelineWindow.canPaginate('b')`.
   It recurses until enough visible events have been added.
2. That calls `TimelineWindow.paginate` → `room.paginate(query)`, which
   **races** `store.getTimelineEvents` (an IndexedDB seq-range cursor) against
   `createEventsRequest` (network). The IDB result is used only when `up()`
   says it is contiguous with the last event.
3. `rs-virtual-scroll`: `maxRenderSize=100`, `averageItemHeight=48`,
   `bufferSize=10`, so `minOffset = 480px`. `hasEnoughItemsOnTop` is
   `scrollTop > 480 || startIndex > 0`.

**Why history scrolling feels slow (inferred from code):**
- It prefetches only about 10 rows ahead.
- It fetches one 100-event page per round-trip, serially.
- It recomputes `getEvents()` over the whole accumulated window after every
  page.

## Runtime measurements (2026-10-14, content-free probe)
A 60 s scroll up through a long room produced 42 `GET /events` pages (≈4,100
events). Every request had `seq=<n>&before=99&include=timeline,state` and no
`dir`.

| metric | value |
|---|---|
| GET latency | 150–540 ms (typically ~170–250 ms) |
| Response size | ~10–12 KB (encoded) per 100 events |
| Paired 204 | an ~8 ms 204 before each GET, most likely the CORS preflight |
| Main-thread long tasks | 105, 6.9 s total, avg 65 ms, max 97 ms (≈165 ms per page) |
| Gap between pages | 400–1000 ms |

**Conclusion:** the stalls come from serial network pages plus ~165 ms of
main-thread re-rendering per page. Prefetching earlier inside Reddit's
scroller wouldn't remove the render cost. A separate lightweight reader fed
by a render-free backfill would.

Event skeleton (keys only): `{event_id, room_id, sender, type,
origin_server_ts, seq_id: string, content: {msgtype, body, format,
formatted_body?}, unsigned: {age, transaction_id?, redacted_because?,
m.relations: {m.thread: {count, latest_event}, m.annotation: [...]}}}`.

seq_id format: main timeline `"<n>"`; scoped `"<letter><n>"`; thread
`"<parent>.<n>"`. A request anchors with the numeric part: `seq=<n>&before=99`
returns the anchor plus 99 older events.

Absent from the bundle: `m.replace` (no edits) and `m.room.encrypted` (no
E2EE). Redactions (`m.room.redaction`, `unsigned.redacted_because`) and mod
hides (`com.reddit.hide_user_content`) are present.

## Room view and live data (runtime probe in the designated test room, 2026-10-14)

**Shadow structure**
- `rs-app` (open shadow root) contains `rs-rooms-nav` (left, 300 px) and
  `rs-room`.
- `rs-room` (open shadow root) contains, from top to bottom:
  - the header: `rs-room-icon`, `rs-room-typing-banner`,
    `rs-room-settings-button`
  - `rs-room-banners`
  - **`rs-timeline`**, which wraps `rs-virtual-scroll-dynamic` →
    `rs-timeline-event` items
  - `rs-room-info`, the conversation intro, which overlaps the top of the
    timeline in short rooms
  - **`rs-message-composer`**, containing `rs-message-composer-giphys`,
    `-stickers` and `-attachments`

**Sending**
- The native composer sends `PUT /send/m.room.message/{txn}` with
  `{msgtype, body}`.
- The server answers in about 330 ms. The row appears in `room_timeline`
  **about 550 ms after Enter**, so the app's sync writes promptly.

**Reactions**
- `PUT /send/m.reaction/{txn}` with
  `{"m.relates_to": {event_id, key, rel_type: "m.annotation"}}`.
- **Only Reddit's snoomoji keys are accepted.** Anything else fails with
  `400 M_INVALID_ARGUMENT_VALUE "reaction key is not supported"`.
  - Keys are image filenames served from `https://i.redd.it/<key>`.
  - The bundle has a quick set of 5 (upvote, joy, care, wave, doge) and a full
    set of 41.
- Reactions are **not stored as rows**. The target message row is
  *redelivered* in place (`unsigned["com.reddit.redelivered"] = true`) with
  `unsigned["m.relations"]["m.annotation"] = [{key, count, origin_server_ts,
  current_user_annotation_event_id?}]`.
  - To un-react, redact `current_user_annotation_event_id`.

**Threads**
- A reply is an `m.room.message` with
  `{"m.relates_to": {rel_type: "m.thread", event_id: root, is_falling_back:
  true, "m.in_reply_to": {event_id: root}}}`.
- It is stored with key `["", "<rootSeq>", n]` and `seq_id: "<rootSeq>.<n>"`.
- Fetching a thread's history: `GET /events?parent=<root seq_id>&dir=b&before=100&include=timeline,state`,
  then `seq=<oldest reply n>&before=99` (scope stays `""`; `parent` is `<parent_id>:<seq>` only for a
  root that is itself scoped). From `Thread.getParentId()` and `paginate()` in the chat bundle
  (2026-10-15). Live probe: a message with no replies as `parent` returns 200 and `events: []`.
- The root is redelivered with `m.relations["m.thread"] = {count,
  latest_event, current_user_participated, com.reddit.thread_heroes_user_ids}`.

**Deletion**
- `PUT /redact/{eventId}/{txn}` with `{}`.
- The deleted message's row is redelivered with content stripped (only
  `m.relates_to` is kept) plus `unsigned.redacted_because` / `redacted_by`.

**GIFs**
- The native picker downloads the GIF from GIPHY, uploads it, and sends
  `m.image` with `{url: mxc://reddit.com/<id>, info: {w, h, mimetype:
  image/gif, size}, body: "Image", com.reddit.nsfw_image: bool,
  com.reddit.blurred_url: mxc://reddit.com/blur_<id>}`.

**Media**
- `GET /_matrix/media/v3/download/<server>/<id>` and `/thumbnail/…` need **no
  auth**. They redirect to `i.redd.it` / `preview.redd.it`.

**Other rows**
- Rows can have no `type` at all (placeholders for hidden or filtered
  events).

**Implication for live updates:** new rows *and* in-place redeliveries both
have to be detected. Polling for `seq > last` alone would miss reactions,
thread counts and deletions.

## Navigation (verified in the test room)

**The chat app routes in memory**
- The app routes with `<rs-history mode="memory" track-change>` in the
  page's light DOM. Changing the URL (`pushState` + `popstate`) does
  **nothing**; the app mirrors its route into the URL itself.
- To navigate, call `<rs-history>.navigate(path)` from the **page** JS world.
  The extension does this through `src/page/bridge.js` (`"world": "MAIN"`),
  which listens for a `brc:navigate` CustomEvent carrying a string path. It
  causes no page reload.

**Routes** (from `rs-app`'s router): `/`, `/rooms`, `/room/create`,
`/room/:id`, `/room/:id/settings/:setting`, `/room/:id/event/:eventid`,
`/room/:id/event/:eventid/thread`, `/requests`, `/threads`, `/user/...`.
- `/room/:id/event/:eventid/thread` opens the native **thread view**
  (`rs-thread`). It takes over the timeline's area and has its own composer.
- Permalinks in the browser look like
  `/chat/room/{encodeURIComponent(roomId)}/event/{eventId}`.

**Signed-in user**
- `chat:matrix-user-id` is absent in current sessions.
- The access token is a JWT whose **`aid`** claim is the `t2_…` account id,
  so the user is `@<aid>:reddit.com`. Verified against the sender of a
  message sent in the test room.

**Stacking (relevant for anything drawn over the room)**
- `rs-app`/`rs-room` containers are positioned, and the composer's popups
  (GIF picker, menus) are positioned **without** a z-index.
- A page-level fixed layer can therefore sit above both the containers and
  the popups, or below both, but not between them.
- Inserting our layer into `rs-room`'s shadow root **right after
  `rs-timeline`** puts it between them in tree order: above the room
  containers and below the composer and its popups.
- Hiding `rs-timeline` with `visibility: hidden` keeps it laid out
  (`offsetHeight > 0`) and `virtualScroll.stickToBottom` true, so the app
  keeps sending read receipts.

## Hosting Reddit's own message element (verified in the test room)

**Rendering**
- `rs-timeline-event` renders anywhere: its controllers get the Matrix client from
  a global service registry (`z.get("matrix")`), not from an ancestor.
- Inputs: `event` (a MatrixEvent), `compact` (continuation row), `threadRoot`,
  `lastLiveItem`, `isInitial`.
- In page JS, the client is reachable as `rs-timeline.roomController.matrix.client`.
  - `client.getRoom(id).findEventById(id)` returns the live object for loaded events.
  - `client.getEventMapper()(raw)` builds one from raw JSON for anything else (older
    history). Mapped events are not added to the room and render identically.
- Mounting makes no write requests: only image GETs, no receipts or read markers.
- Cost: about 1.6 ms per element.

**Actions**
- Handled inside the element itself: reactions (picker and chips), hovercard (View
  profile, Block user) and report (its own dialog).
- Handled by `rs-timeline`, or by `rs-room`'s bindings on the timeline element:
  - `open-delete-message-modal-event`, which opens `rs-delete-message-modal` *inside*
    rs-timeline's shadow root. This is a plain fixed element, not a top-layer dialog.
  - `open-thread`, which goes to `sideViewController.openThread`.
  - `hovercard-block-action`, `remove-local-thread-reply`, `block-user`
    (on rs-room), and `send-timeline-telemetry`.
- Elements hosted elsewhere must re-dispatch these events on `rs-timeline`.
- Because the delete dialog lives inside rs-timeline, hide only its list
  (`rs-virtual-scroll-dynamic`), never rs-timeline itself.

**Event visibility (`sB.isEventVisible`)**
- Shown:
  - `m.room.message` with an allowed msgtype
  - `m.sticker`
  - `m.room.member`, except in direct, titled-direct and some channel cases, when
    the leave follows an invite, or when it's a kick
  - `m.room.name`, outside DMs
  - `com.reddit.persistent_messaging_settings`
- Hidden:
  - redacted events, unless they're a thread root with replies
  - blocked senders, unless the sender or the viewer is a host or mod
- The only delimiter is the date separator (`rs-timeline-delimiter`); there is no
  unread line.
- Chat type comes from state `com.reddit.chat.type` (`content.type`, e.g.
  `"direct"`).

## Moderation and safety display rules (from the bundle)

**`com.reddit.potentially_toxic`**
- An event whose `unsigned["m.relations"]["com.reddit.potentially_toxic"]`
  has `collapse: true` is shown collapsed.
- The exceptions: the viewer is a moderator, or the sender, or the message has
  a `com.reddit.approved` annotation.

**`com.reddit.hide_user_content`**
- A timeline event `{remove: true, target_user_id}`, or an `m.room.member`
  relation `{remove: true}`, hides all of that user's content in the room.

**Blocking**
- `rs-app` carries a `blockedusers` attribute.
- `m.ignored_user_list` account data holds the standard Matrix ignore list.

**Room-level NSFW**
- This is gated by `rs-nsfw-channel-confirmation`.
- Images carry `com.reddit.nsfw_image` and `com.reddit.blurred_url`.

## Unknowns (need runtime confirmation, without reading content)
- Whether `/events` is CORS-callable from a content script with a Bearer
  token. Expected yes: the page itself calls it cross-origin.
- Redactions reach `room_timeline` as `m.room.redaction` rows. However,
  `deleteTimelineEventsForUser` (blocked users) and the room-leave cleanup
  delete rows outright, and the extension can't observe those deletions.
- How deep the server lets `dir=b` pagination go, and the rate limits.
- ~~DB name~~ confirmed at runtime: `reddit-chat-store` v1, plus `keyval-store`.
- Whether shadow roots are open (Lit's default is open; nothing seen
  overriding `mode`).
- Encrypted rooms: no `m.room.encrypted` handling was looked at. Reddit chat
  appears to be unencrypted.
