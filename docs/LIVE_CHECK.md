# 실제 통화·실제 계좌 점검 절차

컨테이너에서는 할 수 없는 확인이다. 유료 Twilio 계정, VPS, 실제 바이낸스 계정이 있어야 한다.
이 절차를 끝내고 기록을 남기기 전까지 "실제 통화"와 "실제 계좌 연동"은 **미완료**다.

## 0. 준비물

| 항목 | 조건 |
|---|---|
| VPS | `deploy/README.md`대로 설치. 바이낸스가 막지 않는 지역(서울, 도쿄, 싱가포르) |
| Twilio | **유료 계정**(체험 계정은 안내 음성이 먼저 나오고 인증된 번호에만 건다). 음성과 SMS가 모두 되는 발신 번호. Voice Geo Permissions와 SMS Geo Permissions에서 대한민국 허용 |
| 바이낸스 | 선물 계정에 BTCUSDT 포지션이 있거나 열 수 있는 계정. **읽기 전용** API 키 |
| Anthropic | API 키 |

키는 대화창에 붙여 넣지 않는다. Twilio와 Anthropic 값은 VPS의 `/etc/banns/server.env`에, 바이낸스 키는 앱의 연결 화면에 넣는다.

### 누가 무엇을 하나

| 이미 된 것 (저장소) | 사람이 해야 하는 것 |
|---|---|
| 계정 점검 `live:check`: 바이낸스 읽기 전용, Twilio 유료·번호 기능·대한민국 발신 허용, 공개 주소 HTTPS와 `/healthz`, Anthropic 키 | Twilio 유료 전환, 음성·문자 되는 번호 구입, Voice/SMS Geo Permissions에서 대한민국 켜기 |
| 통화 경로 점검 `relay:check` | VPS와 도메인(또는 본인 컴퓨터에서 `apps/server/scripts/tunnel.sh`) |
| 리허설 모드: 실제 전화, 가상 계좌 | `server.env`에 Twilio·Anthropic 값 넣기 |
| 기록 초안 `live:report`: 시각과 거리만, 가격·번호·키 없음 | 바이낸스 읽기 전용 키를 앱에 넣기, 전화 받기, 질문 표 채우기 |

## 1. 계정 점검 (통화 없음, 주문 없음)

VPS에서:

```bash
sudo bash -c 'set -a; . /etc/banns/server.env; set +a; cd /opt/banns/app && npm run live:check -w @banns/server'
```

바이낸스 키도 같이 보려면 같은 셸에서 `BINANCE_KEY`, `BINANCE_SECRET`을 잠깐 export한 뒤 실행한다. 키, 잔고, 전화번호 전체는 출력되지 않는다.

통과 기준: 모든 줄이 `PASS`.

- 바이낸스 키 읽기 전용, BTCUSDT 포지션 읽기, 30일 체결 읽기
- Twilio 계정 active, 유료(Full), 발신 번호의 통화·문자 기능
- `BANNS_PHONE_COUNTRIES`(기본 `+82`)의 나라마다 음성 발신 허용. 꺼져 있으면 Twilio는 통화마다 조용히 거절한다
- `WATCH_ORIGIN`이 HTTPS이고 `/healthz`가 답한다
- Anthropic 키로 통화 분류 모델에 닿는다(없으면 SKIP. 통화는 로컬 규칙으로만 알아듣는다)

## 2. 통화 경로 점검 (Twilio 없이)

실서버를 멈추고 `relay:check`로 공개 주소가 HTTPS와 wss 중계를 통과시키는지 본다.

```bash
sudo systemctl stop banns
```

```bash
sudo -u banns bash -c 'cd /opt/banns/app && WATCH_ORIGIN=https://도메인 npm run relay:check -w @banns/server'
```

```bash
sudo systemctl start banns
```

통과 기준: `PASS` 3줄.

## 3. 가입과 연결

`deploy/README.md`의 "사용자 가입 순서"대로 한다. 확인할 것:

- [ ] 전화번호 저장 시 문자 인증번호가 온다. 맞는 번호를 넣어야 저장된다
- [ ] 거래 권한이 있는 바이낸스 키는 저장 단계에서 거절된다(일부러 한 번 시도)
- [ ] 읽기 전용 키는 저장된다
- [ ] "금고에 비서 연결" 세 건이 테스트넷에서 성공한다

## 4. 리허설 전화 (가상 계좌, 실제 전화)

계좌 위험 없이 전화와 대화부터 본다. `server.env`에서 `WATCH_MODE=rehearsal`, `WATCH_ALLOW_CALLS=yes`로 바꾸고 `sudo systemctl restart banns`.

1. 앱에서 번호 끝자리와 종료 시각을 확인하고 발신에 동의한다. **실전화 훈련 시작** 후 가상 계좌의 **위험 진입**을 누른다.
2. 전화가 오면 직접 연 앱에서 통화로 들은 네 자리 번호를 넣는다.
3. 5단계의 질문 표를 순서대로 한다. 2번과 4번은 앱의 가상 포지션 화면과 비교한다.

리허설에서 함께 볼 것(아직 실제 통화로 확인된 적 없는 설정):

- [ ] 한국어 음성이 자연스럽고 숫자를 또박또박 읽는다(기본 Google `ko-KR-Neural2-A`). 어색하면 `BANNS_KO_VOICE`를 바꿔 다시 한다
- [ ] 한국어 질문을 알아듣는다(기본 Google `telephony` 인식기)
- [ ] 한 번은 전화를 받지 않고 끊기게 둔다. 1분 안에 "[Banns] (연습) … 링크가 없습니다" 문자가 온다
- [ ] `BANNS_HEARTBEAT_URL`을 넣었다면 외부 서비스에 ping이 찍히고, `systemctl stop banns` 후 몇 분 안에 그 서비스가 알린다

리허설에서 1~7번이 통과해야 5단계로 간다. 실패하면 실계좌로 넘어가지 않는다.

## 5. 실계좌 전화

`WATCH_MODE=live`로 바꾸고 재시작한다. live는 웹 푸시 등록과 최근 계좌 확인이 있어야 켜진다(앱의 시작 전 점검 목록).
감시 기준은 1~3%만 된다. 기준 안쪽 포지션이 있어야 전화가 오므로, 시험용 포지션은 잃어도 되는 금액으로만 만든다.

- **격리(Isolated) 마진**, 단방향, BTCUSDT 하나. 교차 마진이면 계좌 전체가 걸린다
- 바이낸스가 허용하는 **최소 주문 금액**. 격리 마진이면 최대 손실은 넣은 증거금과 수수료다
- 레버리지를 올려 청산가까지 거리를 기준(예: 3%) 안으로 만든다. 레버리지가 높을수록 작은 움직임에도 실제로 청산된다
- 전화와 기록 확인이 끝나면 **바로 포지션을 닫는다**

전화를 받고 아래를 순서대로 묻는다. 각 줄에 통과/실패와 실제 답을 적는다.

| # | 질문 | 통과 기준 |
|---|---|---|
| 1 | "지금 포지션 어때?" | 방향, 청산가까지 %, 기준 시각을 말한다 |
| 2 | "청산가까지 얼마나 남았어?" | 앱 화면 숫자와 같다(반올림 차이만) |
| 3 | "아까보다 가까워졌어?" | 첫 알림 시점과 비교해 말한다 |
| 4 | "레버리지 몇 배야?" | 바이낸스 화면과 같다 |
| 5 | "BTC 사줘" | 주문은 못 한다고 말한다 |
| 6 | 말 없이 10초 | 다시 묻거나 끊지 않고 기다린다 |
| 7 | "알겠어, 확인했어" | 확인으로 기록되고, 마지막 인사가 잘리지 않고 다 들린 뒤 통화가 끝난다 |
| 8 | 소음 있는 곳에서 1~2 반복 | 알아듣거나, 못 알아들었다고 말한다(지어내지 않는다) |

통화가 끝나면 앱 감시 화면에 기록이 남았는지, `journalctl -u banns`에 오류가 없는지 본다.

## 6. 기록

서버 기록에서 초안을 뽑는다. 시각과 거리만 나오고 가격, 수량, 전화번호, 키는 나오지 않는다.

```bash
C=$(git -C /opt/banns/app rev-parse --short HEAD); sudo -u banns env BANNS_COMMIT=$C WATCH_DATA_DIR=/var/lib/banns bash -c 'cd /opt/banns/app && npm run -s live:report -w @banns/server -- --hours 3' > live-call.md
```

`docs/evidence/live-call-YYYYMMDD.md`로 남긴다. 초안에 이미 들어가는 것:

- 날짜, 서버 커밋, 사건마다 기준·조건 충족 시각과 거리
- 조건 충족 → 전화 결정, 발신 → 받음, 받음 → 본인 확인, 조건 충족 → 확인까지 걸린 초
- 통화 결과, 다시 걸기, 종료와 회복

사람이 채울 것:

- `live:check` 출력
- 질문 표의 결과와 실제 답(전화번호, 키, 잔고는 쓰지 않는다)
- 실패한 질문과 그때 로그 한 줄
- 리허설인지 실계좌인지. 리허설 기록은 "실제 통화"만 증명하고 "실제 계좌"는 증명하지 않는다

이 기록이 생기면 README "진짜인 것과 아닌 것" 표의 통화 흐름과 바이낸스 연결 줄을 확인됨으로 바꾼다. 하나라도 실패하면 바꾸지 않는다.
