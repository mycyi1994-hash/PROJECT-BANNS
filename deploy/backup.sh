#!/usr/bin/env bash
# A consistent copy of the SQLite database (VACUUM INTO works while the server writes), seven kept.
# The copy holds sealed phone numbers and exchange keys: they open only with BANNS_DATA_KEY.
set -euo pipefail
umask 077
DIR="${1:-/var/lib/banns}"
mkdir -p "$DIR/backups"
OUT="$DIR/backups/banns-$(date -u +%Y%m%d).sqlite"
rm -f "$OUT"
node -e 'const {DatabaseSync}=require("node:sqlite"); const db=new DatabaseSync(process.argv[1]); db.prepare("VACUUM INTO ?").run(process.argv[2]); db.close();' "$DIR/banns.sqlite" "$OUT"
ls -1t "$DIR"/backups/banns-*.sqlite | tail -n +8 | xargs -r rm -f
echo "$OUT"
