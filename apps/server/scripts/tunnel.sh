#!/usr/bin/env bash
# Temporary public HTTPS/WSS address for live call tests, before the VPS exists.
# Twilio's ConversationRelay must reach the server over wss://, so localhost is not enough.
#
#   1. Install cloudflared: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
#   2. bash apps/server/scripts/tunnel.sh          (keeps running; prints the https address)
#   3. In another terminal, start the server with that address as WATCH_ORIGIN, e.g.
#        WATCH_ORIGIN=https://<name>.trycloudflare.com WATCH_HOST=127.0.0.1 npm run start:watch
#   4. Check HTTPS and WSS end to end, without Twilio:
#        WATCH_ORIGIN=https://<name>.trycloudflare.com npm run relay:check -w @banns/server
#
# The address changes every run and the tunnel stops when this script stops: test only.
set -euo pipefail
PORT="${WATCH_PORT:-8787}"
command -v cloudflared >/dev/null || { echo "cloudflared is not installed (see step 1 above)"; exit 1; }
echo "Forwarding a public https address to http://127.0.0.1:$PORT ..."
exec cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$PORT"
