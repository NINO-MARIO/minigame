#!/usr/bin/env bash
# Runs the arena server on THIS computer and gives it a free public https address with Cloudflare's quick tunnel.
# No account and no card needed. The address changes every time, and the computer must stay on.
cd "$(dirname "$0")/.."
PORT=${PORT:-8787}
PORT=$PORT node server/server.js &
SERVER_PID=$!
if command -v cloudflared >/dev/null 2>&1; then
  echo "Public address (copy the https://...trycloudflare.com line into config.js as window.ZW_API):"
  cloudflared tunnel --url "http://localhost:$PORT"
else
  echo "Install cloudflared (free) first, then run this again:"
  echo "  https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
  echo "The server is running on http://localhost:$PORT (press Ctrl+C to stop)."
  wait $SERVER_PID
fi
