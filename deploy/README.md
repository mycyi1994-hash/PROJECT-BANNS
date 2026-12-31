# 파일럿 서버 배포

소형 VPS 한 대에 여러 사용자 서버를 올린다. Caddy가 HTTPS 인증서를 받고, 서버는 `127.0.0.1:8787`에서만 듣는다.

## 준비

- Ubuntu 24.04 VPS, 1 vCPU / 1 GB면 충분하다.
- 지역은 바이낸스 API를 쓸 수 있는 곳으로 고른다(서울, 도쿄, 싱가포르). 미국 지역은 바이낸스가 막는다.
- 도메인은 없어도 된다. 그러면 서버 IP로 만든 무료 주소(`1-2-3-4.sslip.io`)를 쓴다. 자기 도메인을 쓰려면 A 레코드를 VPS 주소로 지정한다.

## 설치

```bash
curl -fsSLO https://raw.githubusercontent.com/mycyi1994-hash/PROJECT-BANNS/claude/bold-cori-1zsa47/deploy/setup.sh
sudo bash setup.sh
```

자기 도메인이 있으면 `sudo BANNS_DOMAIN=banns.example.com bash setup.sh`로 실행한다. 나중에 도메인을 붙여 다시 실행해도 되지만, **로그인과 패스키는 주소에 묶이므로 그 전에 가입한 사람은 다시 가입해야 한다.** 사람을 초대하기 전에 도메인을 정한다.

스크립트가 하는 일:

- Node 22, Caddy, 방화벽(22, 80, 443)을 설치한다.
- 코드를 `/opt/banns/app`에 받고 앱을 빌드한다.
- `/etc/banns/server.env`를 만든다. 데이터 키, 에이전트 시드, 푸시 키는 서버에서 새로 만들고 밖으로 내보내지 않는다.
- `banns` 서비스와 매일 백업 타이머를 켠다.
- 자동 업데이트 타이머를 켠다. 5분마다 브랜치의 새 커밋을 확인하고, 검사가 모두 통과한 커밋만 받아 재시작한다. 새 버전이 뜨지 않으면 이전 버전으로 되돌리고 그 커밋은 다시 시도하지 않는다. 업데이트 중에는 서비스가 잠깐 재시작되어 진행 중인 통화가 끊긴다. 끄려면 `sudo BANNS_AUTO_UPDATE=off bash /opt/banns/app/deploy/setup.sh`, 기록은 `journalctl -u banns-update`.

- 메모리가 2GB보다 작고 스왑이 없으면 2GB 스왑을 만든다.

끝에 `READY https://...`가 나오면 된 것이다. `bash /opt/banns/app/deploy/setup.sh`를 다시 실행하면 최신 코드를 받아 재시작하고, 기존 설정과 데이터는 그대로 남는다.

## 설치 후

Anthropic과 ElevenLabs 키를 넣는다. 입력은 화면에 보이지 않고, 각 서비스에 확인한 뒤 이 서버에만 저장하고 재시작한다.

```bash
sudo bash /opt/banns/app/deploy/keys.sh
```

진짜 모델과의 대화 열 가지를 본다. 모델 사용료가 조금 든다.

```bash
sudo bash /opt/banns/app/deploy/talk.sh
```

나머지 값은 `/etc/banns/server.env`에서 고치고 `sudo systemctl restart banns`로 다시 시작한다.

| 값 | 없으면 |
|---|---|
| `ANTHROPIC_API_KEY` | 대화는 "준비되지 않았어요"라고만 답하고, 브리핑은 고정 문장으로 나간다 |
| `TWILIO_*`, `WATCH_ALLOW_CALLS=yes`, `WATCH_MODE=live` | 전화를 걸지 않는다. 기본값 `shadow`는 걸었을 시점만 기록한다 |

`BANNS_DATA_KEY`는 서버 밖 안전한 곳에 따로 보관한다. 이 키를 잃으면 저장된 전화번호와 거래소 키를 열 수 없다.

## 운영

```bash
sudo bash /opt/banns/app/deploy/invite.sh 5
```

```bash
# CI를 통과한 커밋의 40자리 SHA를 지정합니다.
sudo bash /opt/banns/app/deploy/update.sh "$VERIFIED_SHA"
```

```bash
journalctl -u banns -f
```

- 초대 링크: 한 번만 쓸 수 있고, 서버에는 코드의 해시만 남는다.
- 마스터 링크: `sudo bash /opt/banns/app/deploy/invite.sh master`는 50명까지 들어올 수 있는 링크 하나를 만든다(사람마다 계정은 따로). 새로 만들면 이전 것은 닫힌다. `invite.sh off`로 닫는다. 링크를 아는 사람은 모두 모델과 음성 요금을 쓰게 되므로 공개된 곳에 올리지 않는다.
- 업데이트: 먼저 백업하고, 같은 브랜치를 다시 받아 빌드한 뒤 재시작한다.
- 백업: 매일 05:10 UTC에 `/var/lib/banns/backups`로 암호화한 7일치(`banns-YYYYMMDD.sqlite.enc`)를 남긴다. `BANNS_DATA_KEY` 없이는 열리지 않으니 그 키를 서버 밖 안전한 곳에 따로 보관한다. 계정을 지우면 백업에서도 지운다.
- 외부 감시: healthchecks.io 같은 곳에 1분 주기 체크를 만들고 ping 주소를 `BANNS_HEARTBEAT_URL`에 넣는다. 서버가 죽으면 그쪽이 알린다.
- 서버 IP: `BANNS_SERVER_IP`에 이 서버의 공인 IP를 넣는다. 사용자는 바이낸스 키의 신뢰 IP에 이 값을 넣어야 키가 저장된다.

## 사용자 가입 순서

`invite.sh`가 출력한 링크를 열고 **시작하기**를 누르면 된다. 비밀번호도 키도 없다. 로그인은 그 기기에 남는다(30일 동안 쓰지 않으면 끝난다). 다른 기기에서도 들어오거나 로그아웃 뒤 돌아오려면 계정 화면에서 **Face ID 로그인 켜기**를 누른다(패스키). 링크 하나로 한 명만 가입한다. 반스는 앱에서 고른 언어로 말한다.

테스트넷 금고까지 쓰는 계정은 따로 가입한다(`https://도메인/?view=connect&server=1&wallet=1`):

1. 앱에서 테스트넷 금고를 만든다.
2. `https://도메인/?view=today&server=1`을 열고, 초대 코드와 금고 주소를 넣은 뒤 소유자 지갑으로 서명한다.
3. 바이낸스 읽기 전용 키를 저장한다(신뢰 IP에 서버 IP를 넣은 키만 받는다). `live` 모드면 전화번호도 저장한다.
4. "금고에 비서 연결"을 누른다. 지갑에서 세 건이 나간다:
   - 에이전트 지정
   - 내 주소 등록
   - 에이전트 가스 0.01 tBNB
5. 감시 탭에서 푸시를 켜고, 첫 밤은 앱에서 직접 켠다. 이후에는 대화로 예약할 수 있다.

## 검증 상태

**컨테이너에서 확인한 것 (12/14)**

- Caddy HTTPS(내부 인증서) 뒤에서 `shadow` 다중 사용자 서버가 떴다.
- BSC 테스트넷의 실제 금고 소유자 서명으로 가입했다.
- 브리핑이 실제 금고 잔고를 읽었다.
- 감시 화면이 같은 세션으로 열렸다.
- 다른 Origin은 거절됐다.
- 백업 사본이 열렸다.

**실제 VPS에서 확인한 것 (2026-12-23, Vultr, Ubuntu 26.10)**

- `setup.sh` 한 번으로 설치됐고, 무료 주소에 HTTPS 인증서가 발급됐고, `/healthz`가 외부에서 응답했다.
- `keys.sh`로 넣은 Anthropic 키로 진짜 모델이 답했다.

**아직 확인하지 않은 것** (절차와 점검 도구: [`docs/LIVE_CHECK.md`](../docs/LIVE_CHECK.md))

- 서버를 껐다 켠 뒤의 자동 기동
- 실제 기기의 푸시 수신
- 실제 Twilio 통화
- "금고에 비서 연결" 버튼의 테스트넷 거래(소유자 지갑의 tBNB 부족)

### 업데이트 확인

운영자는 Pages의 verify 작업에서 성공한 SHA를 확인하고 `VERIFIED_SHA`에 설정합니다. 업데이트 스크립트는 그 커밋이 지정 브랜치에 속하는지 확인합니다. CI 상태를 직접 조회하지 않습니다. 같은 서버에서 빌드를 먼저 마치고 백업을 수행한 뒤 서비스를 교체합니다. 감시가 없는 시간에 진행하세요. 재시작 후 기본 포트 8787의 `/healthz` 확인이 실패하면 이전 코드와 서비스 파일로 돌아가고 실패 상태를 반환합니다. 데이터베이스는 그대로 유지되므로 하위 호환성이 없는 스키마 변경은 별도 복구 계획이 필요합니다. 이전 릴리스와 실패한 빌드는 점검 후 정리하세요.
