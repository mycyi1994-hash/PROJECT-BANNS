#!/usr/bin/env bash
# Keeps this server on the newest revision of its branch whose checks all passed. Run by banns-update.timer.
# A revision that fails to come up is undone, and is not tried again.
set -euo pipefail
APP="${BANNS_APP:-/opt/banns/app}"
STATE="${BANNS_UPDATE_STATE:-/var/lib/banns-update}"
BRANCH=$(git -C "$APP" rev-parse --abbrev-ref HEAD)
mkdir -p "$STATE"
exec 9>"$STATE/lock"
flock -n 9 || exit 0

NOW=$(git -C "$APP" rev-parse HEAD)
NEW=$(git -C "$APP" ls-remote origin "refs/heads/$BRANCH" | cut -f1)
[[ $NEW =~ ^[a-f0-9]{40}$ && $NEW != "$NOW" ]] || exit 0
[[ $(cat "$STATE/failed" 2>/dev/null || true) != "$NEW" ]] || exit 0

# Only a revision whose checks have all finished and passed.
SLUG=$(git -C "$APP" remote get-url origin | sed -E 's|^https://github.com/||; s|\.git$||')
RUNS=$(curl -fsS --max-time 20 -H 'Accept: application/vnd.github+json' \
  "https://api.github.com/repos/$SLUG/commits/$NEW/check-runs?per_page=100") || exit 0
node -e '
  const runs = JSON.parse(process.argv[1]).check_runs ?? [];
  const passed = runs.length > 0 && runs.every((r) => r.status === "completed" && ["success", "skipped", "neutral"].includes(r.conclusion));
  process.exit(passed ? 0 : 1);' "$RUNS" || exit 0

echo "Updating $NOW -> $NEW"
[[ -z ${BANNS_UPDATE_DRY:-} ]] || exit 0
healthy() { curl -fsS --max-time 5 http://127.0.0.1:8787/healthz >/dev/null 2>&1; }
if BANNS_SHA=$NEW bash "$APP/deploy/setup.sh" && healthy; then
  echo "Now at $NEW"
  exit 0
fi
echo "$NEW did not come up. Going back to $NOW." >&2
echo "$NEW" > "$STATE/failed"
BANNS_SHA=$NOW bash "$APP/deploy/setup.sh"
exit 1
