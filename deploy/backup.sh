#!/usr/bin/env bash
# An encrypted, consistent copy of the database, seven kept (apps/server/src/backup.ts).
# The key is derived from BANNS_DATA_KEY: without it a backup is unreadable. Restore with
#   npm run backup -w @banns/server -- restore /var/lib/banns/backups/banns-YYYYMMDD.sqlite.enc /tmp/restored.sqlite
set -euo pipefail
umask 077
export WATCH_DATA_DIR="${1:-/var/lib/banns}"
cd "$(dirname "$0")/../apps/server"
node --import tsx src/backup.ts backup
