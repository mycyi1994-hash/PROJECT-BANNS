#!/usr/bin/env bash
# Prints one-time invite codes (default 1, at most 20). Only their hashes are stored.
set -euo pipefail
N="${1:-1}"
cd /opt/banns/app/apps/server
exec sudo -u banns bash -c 'set -a; . /etc/banns/server.env; set +a; exec node --import tsx src/invite.ts "$0"' "$N"
