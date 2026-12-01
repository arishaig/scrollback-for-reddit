#!/bin/sh
# Runs the end-to-end overlay checks against the synthetic fixture in headless Chromium.
# usage: tests/e2e/run.sh [path-to-chromium]
set -eu
cd "$(dirname "$0")/../.."
CHROME=${1:-$(command -v chromium || command -v google-chrome || echo /usr/lib/chromium/chromium)}
OUT=$(mktemp -d)
python3 tests/fixture/server.py 8765 & SERVER=$!
"$CHROME" --headless=new --remote-debugging-port=9333 --user-data-dir="$OUT/profile" --window-size=1280,860 \
  "http://127.0.0.1:8765/chat/room/!fixture%3Areddit.com?n=3000" >/dev/null 2>&1 & BROWSER=$!
trap 'kill $SERVER $BROWSER 2>/dev/null; wait $BROWSER 2>/dev/null; sleep 1; rm -rf "$OUT" 2>/dev/null || true' EXIT
sleep 3
node tests/e2e/fixture.e2e.mjs 9333 "$OUT"
