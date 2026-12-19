#!/usr/bin/env bash
# One small Ubuntu 24.04 VPS for the Banns pilot. Run as root; safe to run again.
#
#   sudo BANNS_DOMAIN=banns.example.com bash setup.sh
#
# Before: point the domain's A record at this server, and pick a region where Binance's API is
# available to you (not the US; Seoul, Tokyo or Singapore). The server reads futures positions there.
# After: fill the empty values in /etc/banns/server.env, then `systemctl restart banns`.
set -euo pipefail
DOMAIN="${BANNS_DOMAIN:?Set BANNS_DOMAIN to the domain name of this server}"
BRANCH="${BANNS_BRANCH:-claude/bold-cori-1zsa47}"
REPO="${BANNS_REPO:-https://github.com/mycyi1994-hash/PROJECT-BANNS.git}"
APP=/opt/banns/app
ENV=/etc/banns/server.env

[[ $EUID -eq 0 ]] || { echo "Run as root (sudo)."; exit 1; }
[[ "$DOMAIN" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "BANNS_DOMAIN must be a plain domain name."; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q ca-certificates curl git caddy ufw
if ! node -v 2>/dev/null | grep -Eq '^v(2[2-9]|[3-9][0-9])\.'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -q nodejs
fi

id banns >/dev/null 2>&1 || useradd --system --home-dir /var/lib/banns --shell /usr/sbin/nologin banns
install -d -o banns -g banns -m 700 /var/lib/banns
install -d -m 755 /opt/banns

# The code is root-owned and read-only to the service.
if [[ -d $APP/.git ]]; then
  git -C "$APP" fetch -q origin "$BRANCH"
  git -C "$APP" checkout -q -B "$BRANCH" FETCH_HEAD
else
  git clone -q --branch "$BRANCH" "$REPO" "$APP"
fi
# No package install scripts run (they would run as root). None are needed for the server or the
# app build: esbuild uses its prebuilt platform package, the hashing libraries fall back to JS.
(cd "$APP" && npm ci --ignore-scripts --no-audit --no-fund && npm run build -w @banns/assistant)

# Secrets are made here once and never leave the server. Existing values are kept.
install -d -o root -g banns -m 750 /etc/banns
if [[ ! -f $ENV ]]; then
  VAPID=$(cd "$APP/apps/server" && node -e 'const k=require("web-push").generateVAPIDKeys(); console.log(k.publicKey+" "+k.privateKey)')
  cat > "$ENV" <<CONF
# Banns server settings. Made by deploy/setup.sh on $(date -u +%F). Keep this file private.
WATCH_USERS=on
# shadow: reads positions and records when it would call, without calling. live: real calls (needs Twilio below).
WATCH_MODE=shadow
WATCH_HOST=127.0.0.1
WATCH_PORT=8787
WATCH_ORIGIN=https://$DOMAIN
WATCH_DATA_DIR=/var/lib/banns
# Seals phone numbers and exchange keys. Losing it loses them; back it up somewhere safe.
BANNS_DATA_KEY=$(openssl rand -hex 32)
# One seed for every user's agent key. BSC TESTNET ONLY: the server refuses any other chain.
BANNS_AGENT_SEED=0x$(openssl rand -hex 32)
BANNS_AGENT_NETWORK=bsc-testnet
BANNS_RPC=https://bsc-testnet-rpc.publicnode.com
# Web Push for alerts and the morning brief.
VAPID_PUBLIC_KEY=${VAPID% *}
VAPID_PRIVATE_KEY=${VAPID#* }
VAPID_SUBJECT=https://$DOMAIN
# Chat, morning brief and in-call questions. Without it chat says it is not ready and briefs use fixed sentences.
ANTHROPIC_API_KEY=
# For WATCH_MODE=live: a paid Twilio account (trial accounts cannot use the call relay).
# TWILIO_FROM must also send SMS: a new number is saved only after a texted code comes back.
WATCH_ALLOW_CALLS=no
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_FROM=
# Numbers users may register (comma-separated country codes), and calls a day for the whole server.
BANNS_PHONE_COUNTRIES=+82
BANNS_CALLS_PER_DAY=50
# Strongly recommended: an outside dead-man check (https ping URL, e.g. healthchecks.io), pinged every minute
# while healthy. Without it nobody is told when this server dies at night.
BANNS_HEARTBEAT_URL=
# This server's public IP, shown to users for their Binance key's trusted-IP list (keys without one are refused).
BANNS_SERVER_IP=$(curl -fsS4 --max-time 5 https://api.ipify.org || true)
# Optional: Korean call voice and recognizer (defaults: Google ko-KR-Neural2-A, Google telephony). Unverified.
# BANNS_KO_TTS_PROVIDER=Google
# BANNS_KO_VOICE=ko-KR-Neural2-A
# BANNS_KO_STT_PROVIDER=Google
# BANNS_KO_SPEECH_MODEL=telephony
# Assistant replies a day for the whole server (each user also has 30 an hour, 200 a day).
BANNS_CHAT_PER_DAY=1000
CONF
fi
chown root:banns "$ENV"
chmod 640 "$ENV"

install -m 644 "$APP/deploy/banns.service" /etc/systemd/system/banns.service
install -m 644 "$APP/deploy/banns-backup.service" /etc/systemd/system/banns-backup.service
install -m 644 "$APP/deploy/banns-backup.timer" /etc/systemd/system/banns-backup.timer
sed "s/^BANNS_DOMAIN {/$DOMAIN {/" "$APP/deploy/Caddyfile" > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null

ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

systemctl daemon-reload
systemctl enable --now banns banns-backup.timer
systemctl reload-or-restart caddy
sleep 3
systemctl --no-pager --lines=5 status banns || true
echo
echo "Health: curl -s https://$DOMAIN/healthz"
echo "Invites: sudo bash $APP/deploy/invite.sh 5"
if ! grep -q '^BANNS_HEARTBEAT_URL=https://' "$ENV"; then
  echo
  echo "WARNING: BANNS_HEARTBEAT_URL is empty in $ENV. If this server stops at night, no one is told."
  echo "         Add a dead-man ping URL (e.g. healthchecks.io), then: sudo systemctl restart banns"
fi
echo "Agent key gas: each user's agent address needs a little tBNB; the app sends it when the owner links the vault."
