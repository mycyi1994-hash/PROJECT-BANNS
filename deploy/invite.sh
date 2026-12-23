#!/usr/bin/env bash
# Prints one-time invite links (default 1, at most 20). Only a hash of each code is stored.
set -euo pipefail
N="${1:-1}"
cd /opt/banns/app/apps/server
exec sudo -u banns bash -c 'set -eo pipefail; set -a; . /etc/banns/server.env; set +a; NODE_NO_WARNINGS=1 node --import tsx src/invite.ts "$0" | sed "s|^|$WATCH_ORIGIN/#invite=|"' "$N"
