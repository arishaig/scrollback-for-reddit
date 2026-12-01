// Authenticated calls to Reddit's Matrix homeserver, using the chat app's own
// session token. Used for history backfill and message actions (reactions,
// deletes). See docs/FINDINGS.md for the endpoints and payloads.
(function (BRC) {
  "use strict";

  const HOMESERVER = "https://matrix.redditspace.com";
  const PREFIX = "/_matrix/client/v3";
  // Written by the app's auth client as {token, expires}; refreshed at 90% of its lifetime.
  const TOKEN_KEY = "chat:access-token";
  const LEGACY_TOKEN_KEY = "chat:matrix-access-token";

  function readToken(storage = globalThis.localStorage, now = Date.now()) {
    try {
      const cur = JSON.parse(storage.getItem(TOKEN_KEY) || "null");
      if (cur && typeof cur.token === "string" && cur.token && !(cur.expires <= now)) return cur.token;
      const legacy = JSON.parse(storage.getItem(LEGACY_TOKEN_KEY) || "null");
      return typeof legacy === "string" && legacy ? legacy : null;
    } catch {
      return null;
    }
  }

  class ApiError extends Error {
    constructor(message, code, status) {
      super(message);
      this.code = code;
      this.status = status;
    }
  }

  const sleep = (ms, signal) => new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(new ApiError("Cancelled", "aborted"));
    const t = setTimeout(resolve, ms);
    if (signal) signal.addEventListener("abort", () => { clearTimeout(t); reject(new ApiError("Cancelled", "aborted")); }, { once: true });
  });

  let txnCounter = 0;
  const txnId = () => `brc${Date.now().toString(36)}${(txnCounter++).toString(36)}`;

  /**
   * Performs one authenticated request. Retries network errors and 5xx (up to
   * 3 times), waits out 429 rate limits, and never retries 4xx.
   * @returns parsed JSON body ({} for 204).
   */
  async function request(method, path, opts = {}) {
    const { body, signal } = opts;
    const fetchFn = opts.fetchFn || globalThis.fetch.bind(globalThis);
    const storage = opts.storage || globalThis.localStorage;
    const url = path.startsWith("http") ? path : `${BRC.HOMESERVER}${PREFIX}${path}`; // overridable for the test fixture
    for (let attempt = 0; ; attempt++) {
      const token = readToken(storage); // re-read each time: the app refreshes it
      if (!token) throw new ApiError("Not signed in to chat (no access token). Reload the chat page.", "no-token");
      const headers = { Authorization: `Bearer ${token}` };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      let res;
      try {
        res = await fetchFn(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal, credentials: "omit" });
      } catch (e) {
        if (signal && signal.aborted) throw new ApiError("Cancelled", "aborted");
        if (attempt >= 3) throw new ApiError(`Network error: ${e.message}`, "network");
        await sleep(1000 * 2 ** attempt, signal);
        continue;
      }
      if (res.status === 204) return {};
      if (res.ok) return res.json();
      let err = {};
      try { err = await res.json(); } catch { /* no body */ }
      if (res.status === 429) {
        await sleep(Math.max(1000, err.retry_after_ms || 5000), signal);
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        throw new ApiError(err.error ? `Not allowed: ${err.error}` : `Server refused the request (${res.status}). Reload the chat page and try again.`, "auth", res.status);
      }
      if (res.status >= 400 && res.status < 500) throw new ApiError(err.error || `Request failed (${res.status})`, "client", res.status);
      if (attempt >= 3) throw new ApiError(`Server error ${res.status}`, "http", res.status);
      await sleep(1000 * 2 ** attempt, signal);
    }
  }

  const room = (roomId) => `/rooms/${encodeURIComponent(roomId)}`;

  const api = {
    request,
    // Reddit only accepts its snoomoji keys (BRC.snoomoji).
    react: (roomId, eventId, key, opts) => request("PUT", `${room(roomId)}/send/m.reaction/${txnId()}`,
      { ...opts, body: { "m.relates_to": { event_id: eventId, key, rel_type: "m.annotation" } } }),
    redact: (roomId, eventId, opts) => request("PUT", `${room(roomId)}/redact/${encodeURIComponent(eventId)}/${txnId()}`, { ...opts, body: {} }),
    events: (roomId, params, opts) => request("GET", `${room(roomId)}/events?${new URLSearchParams(params)}`, opts),
  };

  Object.assign(BRC, { api, readToken, ApiError, BackfillError: ApiError, sleep, HOMESERVER });
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
