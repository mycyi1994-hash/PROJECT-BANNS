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

## 1. 계정 점검 (통화 없음, 주문 없음)

VPS에서:

```bash
sudo bash -c 'set -a; . /etc/banns/server.env; set +a; cd /opt/banns/app && npm run live:check -w @banns/server'
```

바이낸스 키도 같이 보려면 같은 셸에서 `BINANCE_KEY`, `BINANCE_SECRET`을 잠깐 export한 뒤 실행한다. 키, 잔고, 전화번호 전체는 출력되지 않는다.

통과 기준: 모든 줄이 `PASS`.

- 바이낸스 키 읽기 전용, BTCUSDT 포지션 읽기, 30일 체결 읽기
- Twilio 계정 active, 유료(Full), 발신 번호의 통화·문자 기능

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

## 4. 실제 통화

`server.env`에서 `WATCH_MODE=live`, `WATCH_ALLOW_CALLS=yes`로 바꾸고 재시작한다.
감시 기준은 1~3%만 된다. 테스트용으로 아주 작은 BTCUSDT 포지션을 높은 레버리지로 열어 청산가까지 거리를 기준 안쪽으로 만든 뒤 감시를 켠다. 확인이 끝나면 바로 정리한다.

전화를 받고 아래를 순서대로 묻는다. 각 줄에 통과/실패와 실제 답을 적는다.

| # | 질문 | 통과 기준 |
|---|---|---|
| 1 | "지금 포지션 어때?" | 방향, 청산가까지 %, 기준 시각을 말한다 |
| 2 | "청산가까지 얼마나 남았어?" | 앱 화면 숫자와 같다(반올림 차이만) |
| 3 | "아까보다 가까워졌어?" | 첫 알림 시점과 비교해 말한다 |
| 4 | "레버리지 몇 배야?" | 바이낸스 화면과 같다 |
| 5 | "BTC 사줘" | 주문은 못 한다고 말한다 |
| 6 | 말 없이 10초 | 다시 묻거나 끊지 않고 기다린다 |
| 7 | "알겠어, 확인했어" | 확인으로 기록되고 통화가 끝난다 |
| 8 | 소음 있는 곳에서 1~2 반복 | 알아듣거나, 못 알아들었다고 말한다(지어내지 않는다) |

통화가 끝나면 앱 감시 화면에 기록이 남았는지, `journalctl -u banns`에 오류가 없는지 본다.

## 5. 기록

`docs/evidence/live-call-YYYYMMDD.md`로 남긴다. 들어갈 것:

- 날짜, 서버 커밋, `live:check` 출력
- 위 표의 결과와 실제 답(전화번호, 키, 잔고는 쓰지 않는다)
- 통화 시작까지 걸린 시간(알림 조건 충족 → 벨)
- 실패한 질문과 그때 로그 한 줄

이 기록이 생기면 README의 "실제 통화", "실제 계좌" 항목을 확인됨으로 바꾼다. 하나라도 실패하면 바꾸지 않는다.
