#!/usr/bin/env bash
# Ten conversations answered by the real model (docs/PARTNER.md). Costs a little credit; saves nothing.
#   sudo bash /opt/banns/app/deploy/talk.sh            the model the server uses
#   sudo bash /opt/banns/app/deploy/talk.sh compare    two models side by side
set -euo pipefail
cd /opt/banns/app/packages/agent
exec sudo -u banns bash -c 'ANTHROPIC_API_KEY=$(sed -n "s/^ANTHROPIC_API_KEY=//p" /etc/banns/server.env); export ANTHROPIC_API_KEY
[[ $ANTHROPIC_API_KEY ]] || { echo "Run deploy/keys.sh first."; exit 1; }
exec node --import tsx scripts/talk-check.ts "$@"' talk "$@"
