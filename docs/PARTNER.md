# Banns와 투자 판단을 검토하는 방법

## 내 컴퓨터에서 사용하기

Node.js 24에서 저장소 루트로 이동한 뒤 `npm ci`를 실행합니다. `npm run dev`와 단일 HTML 파일에서는 제한된 연습 응답을 사용합니다. 실제 AI 대화를 하려면 서버를 실행합니다.

1. [서버 환경 설정 예시](../apps/server/.env.example)를 참고해 `apps/server/.env`에 `ANTHROPIC_API_KEY`와 `BANNS_DATA_KEY`를 설정합니다. 후자는 `openssl rand -hex 32`로 한 번 생성해서 안전하게 보관합니다. 이 값을 잃으면 저장한 대화와 기준을 복원할 수 없습니다. 필요하면 `BANNS_CHAT_MODEL`을 계정에서 사용 가능한 모델로 설정합니다. 개인용 기본 모델은 `claude-sonnet-4-6`입니다. 키를 클라이언트 환경 변수나 채팅에 넣지 마세요.
2. `npm run partner:invite`로 최초 가입용 일회성 초대 코드를 발급합니다. `npm run partner`로 웹 앱을 빌드하고 서버를 시작합니다.
3. [로컬 앱](http://127.0.0.1:8788/)에서 **로그인하고 대화하기**를 선택합니다. 발급받은 초대 코드를 입력하고 개인 로그인 키를 비밀번호 관리자에 보관한 후 계정을 만듭니다. 재로그인에는 개인 로그인 키만 사용합니다.

개인용 서버는 이 컴퓨터의 루프백 주소에만 열립니다. 포트는 `BANNS_PARTNER_PORT`, 저장 경로는 `BANNS_PARTNER_DIR`로 지정할 수 있습니다. 기본 데이터 폴더는 `apps/server/data/partner`입니다. 기존 야간 감시 서버의 계정과 데이터는 분리됩니다. 감시와 통화는 이 실행 모드에서 모의 동작합니다. 모의 포지션과 체결 기록은 실제 AI의 판단 근거로 전달하지 않습니다. 거래소 키, 전화번호, 지갑은 대화에 필요하지 않습니다.

## 이렇게 대화해 보세요

“거래량이 터지면서 저항선을 넘었어. 그런데 종가까지 기다리면 기회를 놓칠까 봐 불안해.”

- **반대 관점**을 요청합니다. 반스가 내 관찰과 해석을 구분하고, 같은 현상을 설명할 다른 가설을 제시하는지 봅니다.
- **에이전트**에서 거래쌍과 봉 간격을 고르고 조회합니다. 바이낸스 공개 현물 데이터에서 마지막 마감 봉을 직전 20개 봉과 비교합니다. 장중 고점과 종가, 거래량 배수를 구별합니다. 모델이 시세 도구를 사용할 때는 대화 시점에 다시 조회하므로 직전에 본 화면과 마감 시각이 다를 수 있습니다.
- “내가 지키고 싶은 건 종가가 확정될 때까지 판단을 미루는 거야.” 메시지 아래의 **내 기준으로 저장**을 누르고 문구를 확인합니다. 직접 저장한 기준은 **내 기록**에서 수정하거나 삭제할 수 있습니다.
- 다음에 **이어가기**로 기존 대화를 열어 새 근거를 추가합니다. 새 대화에서는 이전 대화 본문이 섞이지 않으며 직접 저장한 기준은 참고할 수 있습니다.

## 데이터와 검증 범위

서버 대화에는 모델 사용료가 발생합니다. 서버는 현재 메시지, 같은 대화의 최근 메시지 최대 32개, 최근 기억 최대 40개와 필요한 도구 결과를 모델 제공자에게 보냅니다. 기억 조회 도구로 다른 저장 항목을 읽을 수도 있습니다. 마이크를 켜면 브라우저의 음성 인식 서비스를 이용하며 브라우저에 따라 음성이 외부에서 처리될 수 있습니다. 마이크를 쓸 수 없는 환경에서는 문자로 대화할 수 있습니다.

서버는 대화를 사용자별로 암호화해 최대 30일간 보관하며 화면에 최근 메시지 최대 200개를 복원합니다. 대화를 지워도 따로 저장한 기준은 남습니다. 기준 삭제는 이후 대화의 기억에서 해당 문장을 제거합니다. 과거 채팅에 직접 쓴 문장도 지우려면 해당 채팅까지 삭제합니다. 정적 연습 모드의 대화와 기준은 현재 브라우저에 저장합니다. 비공개 연습 대화에는 저장된 기준을 적용하지 않습니다.

브라우저 테스트는 모의 모델과 합성 시세를 사용합니다. 실제 사용자와 모델의 대화 품질, 마이크 인식률이나 투자 결과를 증명하지 않습니다. 대화 품질은 사용자가 가설을 수정할 때 반론도 바뀌는지, 이미 답한 질문을 반복하지 않는지, 데이터가 없을 때 추측을 멈추는지로 검토합니다.

## Local setup in English

Use Node.js 24 and run `npm ci`. For AI conversation, set `ANTHROPIC_API_KEY` and a persistent `BANNS_DATA_KEY` generated with `openssl rand -hex 32` in `apps/server/.env`. Optionally set `BANNS_CHAT_MODEL`. Run `npm run partner:invite` once and `npm run partner`. Open [Banns](http://127.0.0.1:8788/), enter your invite and save the generated sign-in key privately. No wallet, phone or exchange key is required. The model receives the recent thread, saved principles and tool results. API charges apply. The static demo uses scripted practice replies.
