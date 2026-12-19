#!/usr/bin/env bash
# Pull the branch again, rebuild the app and restart. Data and /etc/banns/server.env are kept.
set -euo pipefail
BRANCH="${BANNS_BRANCH:-claude/bold-cori-1zsa47}"
APP=/opt/banns/app
[[ $EUID -eq 0 ]] || { echo "Run as root (sudo)."; exit 1; }
sudo -u banns /opt/banns/app/deploy/backup.sh /var/lib/banns >/dev/null
git -C "$APP" fetch -q origin "$BRANCH"
git -C "$APP" checkout -q -B "$BRANCH" FETCH_HEAD
# No package install scripts run (they would run as root). None are needed for the server or the
# app build: esbuild uses its prebuilt platform package, the hashing libraries fall back to JS.
(cd "$APP" && npm ci --ignore-scripts --no-audit --no-fund && npm run build -w @banns/assistant)
install -m 644 "$APP/deploy/banns.service" /etc/systemd/system/banns.service
systemctl daemon-reload
systemctl restart banns
sleep 3
systemctl --no-pager --lines=5 status banns || true
