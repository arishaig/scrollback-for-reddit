# AMO listing text (Scrollback for Reddit)

Paste these into Developer Hub → Edit Product Page.

## Name
Scrollback for Reddit

## Summary (max 250 characters)
Unofficial. A fast timeline, full-text search, date navigation and media browsing for Reddit chat. Everything stays in your browser.

## Categories
Social & Communication; Search Tools

## Tags
reddit, chat, search, history, timeline, export

## Description

**Unofficial. Not affiliated with or endorsed by Reddit.**

Reddit chat is slow to scroll and has no way to search. Scrollback for Reddit replaces the message list at reddit.com/chat with a fast one and adds the tools chat is missing. The composer, room list, header and popups stay Reddit's own, so sending text, GIFs, stickers, @mentions and uploads works exactly as before.

**What you get**
• **Fast timeline.** Scroll through years of messages without loading pauses. Messages are Reddit's own components, so reactions, threads, the message menu and moderator tools all work.
• **Full-text search** in one chat or across all of them. Filter by sender, date, kind of content (links, photos, GIFs, videos, stickers, files) and thread replies. Click a result to jump straight to the message.
• **Date navigation.** A calendar of the days that have messages, and a date pill that shows where you are.
• **Links & media.** Every photo, video, GIF, sticker, file and link in a chat in one place, filtered by kind and sender.
• **Export.** Save a chat as JSON or CSV, thread replies included.
• **Analytics.** Activity over time, who talks when, a weekday-by-hour heatmap with sunrise and sunset, most-used words and emoji, conversation stats, reactions and subreddits.
• **Notifications** for new messages while the tab isn't focused (optional).
• **Keyboard shortcuts** for search, date, media, export and analytics. Press Ctrl/⌘+/ for the list.

**Your data stays with you**
• No accounts, no analytics, no telemetry and no remote code.
• It reads Reddit's local chat cache with read-only access and keeps its own search index in your browser.
• Network requests go only to Reddit, using the chat session you're already signed in with: history downloads, and reactions and deletes only when you click them.
• Sending messages always goes through Reddit's own composer.

Opening a chat downloads its full history in the background (older messages merge in without moving what you're reading). Later visits fetch only what's new.

This extension depends on how Reddit's chat page works today, so Reddit changes may break it until it's updated.

Open source (MIT): https://github.com/arishaig/scrollback-for-reddit
Report problems: https://github.com/arishaig/scrollback-for-reddit/issues

## Support site
https://github.com/arishaig/scrollback-for-reddit/issues

## Homepage
https://github.com/arishaig/scrollback-for-reddit

## License
MIT

## Privacy policy
Paste the text of PRIVACY.md.

## Notes to reviewer
No build step: the zip is src/*.js unchanged plus manifest.json, which differs from the repo's only by `background.scripts` (Firefox has no MV3 service worker). Source: https://github.com/arishaig/scrollback-for-reddit (see BUILD.md). The extension reads the signed-in user's `chat:access-token` from localStorage only to call matrix.redditspace.com as that user (history, reactions, deletes). It fetches static icon SVGs from www.redditstatic.com, sanitizes them against an allowlist, and runs no remote code. There is no telemetry; all data stays in the browser.
