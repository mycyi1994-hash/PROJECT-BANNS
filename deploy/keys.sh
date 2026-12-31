#!/usr/bin/env bash
# Asks for the service keys, checks each one with its own service, and saves it on this server only.
# Typing is hidden, and nothing is printed or passed on a command line. Press Enter to skip a key.
#
#   sudo bash /opt/banns/app/deploy/keys.sh
set -euo pipefail
ENV="${BANNS_ENV_FILE:-/etc/banns/server.env}"
[[ -w $ENV ]] || { echo "Run as root (sudo), after setup.sh."; exit 1; }

# Replaces one NAME=value line. The file is rewritten in place, so its owner and mode stay.
save() {
  local line out="" found=
  while IFS= read -r line || [[ -n $line ]]; do
    if [[ $line == "$1="* ]]; then line="$1=$2"; found=1; fi
    out+="$line"$'\n'
  done < "$ENV"
  [[ $found ]] || out+="$1=$2"$'\n'
  printf '%s' "$out" > "$ENV"
}
# ask NAME LABEL: leaves the answer in $VALUE, empty when skipped.
ask() {
  while :; do
    read -rsp "$2 (Enter = 건너뛰기 / skip): " VALUE || VALUE=
    echo
    VALUE="${VALUE//[[:space:]]/}"
    [[ -z $VALUE || $VALUE =~ ^[A-Za-z0-9_-]{8,300}$ ]] && return
    echo "  키 모양이 아닙니다. 다시 붙여 넣어 주세요. / That does not look like a key."
  done
}
# The key reaches curl through a pipe, not its arguments, which any user of the server could list.
status() { printf 'header = "%s: %s"\n' "$1" "$2" | curl -s -K - -o "$BODY" -w '%{http_code}' --max-time 30 "${@:3}" || true; }
BODY=$(mktemp)
trap 'rm -f "$BODY"' EXIT
CHANGED=

ask ANTHROPIC_API_KEY "Anthropic API key"
if [[ $VALUE ]]; then
  # One token, so that an account without credit is noticed here.
  CODE=$(status x-api-key "$VALUE" https://api.anthropic.com/v1/messages -H "anthropic-version: 2023-06-01" \
    -H "content-type: application/json" \
    -d '{"model":"claude-haiku-5-5","max_tokens":1,"messages":[{"role":"user","content":"hi"}]}')
  if [[ $CODE == 200 ]]; then
    save ANTHROPIC_API_KEY "$VALUE"; CHANGED=1; echo "  OK"
  elif grep -qi "credit balance" "$BODY"; then
    save ANTHROPIC_API_KEY "$VALUE"; CHANGED=1
    echo "  저장했습니다. 크레딧이 없습니다: 콘솔의 Billing에서 충전하세요. / Saved, but the account has no credit."
  else
    echo "  저장하지 않았습니다 (응답 $CODE). / Not saved."
  fi
fi

ask ELEVENLABS_API_KEY "ElevenLabs API key"
if [[ $VALUE ]]; then
  CODE=$(status xi-api-key "$VALUE" "https://api.elevenlabs.io/v1/convai/agents?page_size=1")
  if [[ $CODE == 200 ]]; then
    save ELEVENLABS_API_KEY "$VALUE"; CHANGED=1; echo "  OK"
  else
    echo "  저장하지 않았습니다 (응답 $CODE). 키 권한에 ElevenAgents가 켜져 있는지 보세요. / Not saved. Check the key's agents permission."
  fi
fi

value() { sed -n "s/^$1=//p" "$ENV" | tail -1; }
# The voice agent is made here, so nothing has to be set up by hand on elevenlabs.io.
if [[ $(value ELEVENLABS_API_KEY) && ${BANNS_ENV_FILE:-} == "" ]]; then
  if [[ -z $(value ELEVENLABS_AGENT_ID) ]]; then
    ask ELEVENLABS_VOICE_ID "ElevenLabs voice ID, 없으면 Enter"
    [[ -z $VALUE ]] || save ELEVENLABS_VOICE_ID "$VALUE"
  fi
  [[ $(value BANNS_VOICE_SECRET) =~ .{32,} ]] || save BANNS_VOICE_SECRET "$(openssl rand -hex 32)"
  echo "ElevenLabs 음성 에이전트를 준비합니다... / Setting up the voice agent..."
  if AGENT=$(cd /opt/banns/app/apps/server && sudo -u banns bash -c 'set -a; . /etc/banns/server.env; set +a; exec node --import tsx src/voiceagent.ts'); then
    save ELEVENLABS_AGENT_ID "$AGENT"; CHANGED=1; echo "  OK"
  else
    echo "  음성 에이전트를 만들지 못했습니다. 위의 오류를 보내 주세요. / The voice agent could not be set up."
  fi
fi
VALUE=

if [[ $CHANGED && ${BANNS_ENV_FILE:-} == "" ]]; then
  systemctl restart banns
  for _ in {1..20}; do
    sleep 1
    if curl -fsS --max-time 3 http://127.0.0.1:8787/healthz >/dev/null 2>&1; then echo "서버를 다시 시작했습니다. / Server restarted."; exit 0; fi
  done
  echo "서버가 응답하지 않습니다. / The server did not come back:"
  journalctl -u banns -n 15 --no-pager
  exit 1
fi
