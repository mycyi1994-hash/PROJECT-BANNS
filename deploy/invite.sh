#!/usr/bin/env bash
# Prints invite links. Only a hash of each code is stored.
#   invite.sh 5             five links, one person each (default 1, at most 20)
#   invite.sh master [50]   one link for up to that many people; it replaces the last master link
#   invite.sh off           closes the master link; accounts already made stay
set -euo pipefail
cd /opt/banns/app/apps/server
exec sudo -u banns bash -c 'set -eo pipefail; set -a; . /etc/banns/server.env; set +a; NODE_NO_WARNINGS=1 node --import tsx src/invite.ts "$@" | sed "s|^|$WATCH_ORIGIN/#invite=|"' invite "${@:-1}"
