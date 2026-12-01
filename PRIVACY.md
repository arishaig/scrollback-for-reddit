# Privacy

Scrollback for Reddit is an unofficial extension. It is not affiliated with or endorsed by Reddit.

- **No data leaves your browser.** The extension has no server, no analytics, no telemetry and no accounts.
- **What it reads:** on `www.reddit.com/chat` it reads Reddit's own local chat cache and, to download older history, calls Reddit's chat API (`matrix.redditspace.com`) using the access token your browser already holds for your signed-in session. The token is used only for those requests and is never stored by the extension or sent anywhere else.
- **What it stores:** messages and search data are kept in the extension's own IndexedDB in your browser profile. Removing the extension, or clearing its site data, deletes them.
- **Exports** are written only to a file you choose to save.
- **Icons** are fetched from `www.redditstatic.com` (Reddit's public static assets) and used locally.
