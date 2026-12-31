#!/usr/bin/env bash
# Stage the CI-verified revision before a short cutover. Keep data outside the release.
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo "Run as root (sudo)."; exit 1; }
SHA="${1:-}"
[[ $SHA =~ ^[a-f0-9]{40}$ ]] || { echo "Pass the full commit SHA that passed CI."; exit 1; }
APP=/opt/banns/app
BRANCH="${BANNS_BRANCH:-claude/bold-cori-1zsa47}"
exec 9>/run/banns-update.lock
flock -n 9 || { echo "Another update is running."; exit 1; }
PREVIOUS=$(git -C "$APP" rev-parse HEAD)
REPO=$(git -C "$APP" remote get-url origin)
STAGE=$(mktemp -d /opt/banns/release.XXXXXXXX)
git clone --quiet --single-branch --branch "$BRANCH" "$REPO" "$STAGE/app"
git -C "$STAGE/app" merge-base --is-ancestor "$SHA" HEAD
git -C "$STAGE/app" checkout --quiet --detach "$SHA"
(cd "$STAGE/app" && npm ci --ignore-scripts --no-audit --no-fund && npm run build -w @banns/assistant)
sudo -u banns "$APP/deploy/backup.sh" /var/lib/banns >/dev/null
activate() {
  install -m 644 "$APP/deploy/banns.service" /etc/systemd/system/banns.service
  systemctl daemon-reload
  systemctl restart banns
  for attempt in {1..30}; do
    sleep 2
    if systemctl is-active --quiet banns && curl -fsS --max-time 3 http://127.0.0.1:8787/healthz >/dev/null; then
      return 0
    fi
  done
  return 1
}
rollback() {
  trap - ERR
  echo "Activation failed. Restoring $PREVIOUS." >&2
  if [[ -d "$STAGE/previous" ]]; then
    if [[ -d "$APP" ]]; then mv "$APP" "$STAGE/failed"; fi
    mv "$STAGE/previous" "$APP"
  fi
  activate
  echo "Previous service restored. Inspect $STAGE before retrying." >&2
  exit 1
}
trap rollback ERR
systemctl stop banns
mv "$APP" "$STAGE/previous"
mv "$STAGE/app" "$APP"
activate
trap - ERR
echo "Healthy at $SHA. Prior release $PREVIOUS retained in $STAGE/previous."
