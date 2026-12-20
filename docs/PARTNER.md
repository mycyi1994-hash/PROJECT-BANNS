# Banns와 투자 판단을 검토하는 방법

## 개인용 로컬 AI

Linux x86-64 환경에서 Node.js 24, Python 3.11.4 이상과 venv, curl, libcurl을 준비합니다. 저장소 루트에서 실행합니다.

```sh
npm ci
npm run partner:local
```

1. 첫 실행은 모델과 프로그램 약 1.4GB에 더해 Python 패키지를 받습니다. 압축 해제와 패키지 설치를 위해 디스크 4GB 이상을 권장합니다. 설치한 파일은 다음 실행에 재사용합니다. 모델과 실행 파일 압축본은 SHA-256으로 확인합니다.
2. 터미널에 개인용 서버 주소와 최초 가입용 초대 코드가 표시됩니다. [내 컴퓨터에서 열기](http://127.0.0.1:8788/)를 눌러 **로그인하고 대화하기**를 선택합니다. 초대 코드를 넣고 개인 로그인 키를 비밀번호 관리자에 보관한 뒤 계정을 만듭니다. 다음 로그인에는 개인 로그인 키만 사용합니다.
3. **반스와 음성 대화**를 누르고 브라우저에서 마이크를 허용합니다. 문장을 말한 후 잠시 쉬면 인식과 답변이 시작됩니다. 종목명과 숫자를 검토하려면 **보내기 전에 인식한 문장 확인**을 켜고, 필요하면 고쳐서 보냅니다. 말 끊기, 마이크 끄기, 문자 입력도 가능합니다.
4. 터미널에서 Ctrl+C로 종료합니다. 서버가 켜져 있는 동안만 예약 브리핑을 만듭니다. 첫 가입 시 기본 브리핑 시각은 한국 시간 오전 7시 30분입니다. **에이전트 → 아침 브리핑**에서 즉시 생성하거나 시간을 바꾸고 끌 수 있습니다.

기본 모델은 Qwen3 1.7B입니다. CPU 성능에 따라 첫 답변에 수분이 걸릴 수 있습니다. `BANNS_MODEL_SIZE=4B npm run partner:local`은 선택적으로 더 큰 모델을 받습니다. 로컬 모드의 대화 모델은 읽기 전용입니다. 대화와 직접 저장한 원칙을 참고하고, 명시적으로 요청한 현물 마감 봉을 비교합니다. 모델에 계좌, 지갑, 송금, 주문, 설정 변경 권한을 주지 않습니다. 예약과 기록은 화면에서 직접 확정합니다.

이 명령은 `apps/server/.env`를 읽지 않습니다. 모델 및 음성 데이터는 `apps/server/data/runtime`, 사용자 기록은 `apps/server/data/local`에 보관합니다. 각각 `BANNS_RUNTIME_DIR`과 `BANNS_PARTNER_DIR`로 바꿀 수 있습니다. 데이터 암호화 키는 파일 권한을 제한해 `local.key`로 저장합니다. 이 키와 SQLite 파일이 모두 유출되면 기록을 읽을 수 있습니다. 키를 따로 안전하게 백업하세요. 잃으면 기존 기록을 복원할 수 없습니다. 두 폴더 모두 기본 경로에서는 Git에 포함되지 않습니다.

## 다른 환경에서 AI 서버 연결하기

`npm ci`를 실행하고 [설정 예시](../apps/server/.env.example)를 참고해 `apps/server/.env`에 `BANNS_DATA_KEY`를 설정합니다. `openssl rand -hex 32`로 한 번 생성하고 보관합니다. 아래 두 방법 중 하나를 선택합니다.

- **Anthropic**을 쓰려면 `ANTHROPIC_API_KEY`를 설정합니다. 기본 모델은 `claude-sonnet-4-6`이며 `BANNS_CHAT_MODEL`로 변경할 수 있습니다. 모델 사용료가 발생합니다.
- 이미 로컬에서 OpenAI 호환 모델을 실행하고 있다면 `BANNS_LOCAL_PORT`와 `BANNS_LOCAL_MODEL`을 지정합니다. 이 포트의 127.0.0.1 주소에만 요청하며 Anthropic으로 우회하지 않습니다. 인증이 필요한 경우 `BANNS_LOCAL_TOKEN`을 설정합니다. 외부 모델 제공자에게 전달하는 프록시를 쓰면 데이터 처리 방식이 달라집니다.

`npm run partner:invite`로 초대 코드를 발급하고 `npm run partner`를 시작합니다. 앱은 위와 같은 주소를 사용합니다. 기본 저장 폴더는 `apps/server/data/partner`입니다. 모든 개인용 서버는 루프백에서만 열리고 포트는 `BANNS_PARTNER_PORT`로 변경할 수 있습니다. 거래소, 전화번호, 지갑은 필요 없습니다. 야간 감시와 통화는 이 모드에서 모의 동작하며, 개인용 대화와 브리핑에는 모의 계좌 정보를 넣지 않습니다.

## 이렇게 대화해 보세요

“거래량이 터지면서 저항선을 넘었어. 그런데 종가까지 기다리면 기회를 놓칠까 봐 불안해.”

- **반대 관점**을 요청합니다. 반스가 내 관찰과 해석을 구분하고, 같은 현상을 설명할 다른 가설을 제시하는지 봅니다.
- **에이전트**에서 거래쌍과 봉 간격을 고르고 조회합니다. 바이낸스 공개 현물 데이터에서 마지막 마감 봉을 직전 20개 봉과 비교합니다. 장중 고점과 종가, 거래량 배수를 구별합니다. 모델이 시세 도구를 사용할 때는 대화 시점에 다시 조회하므로 직전에 본 화면과 마감 시각이 다를 수 있습니다.
- “내가 지키고 싶은 건 종가가 확정될 때까지 판단을 미루는 거야.” 메시지 아래의 **내 기준으로 저장**을 누르고 문구를 확인합니다. 직접 저장한 기준은 **내 기록**에서 수정하거나 삭제할 수 있습니다.
- 다음에 **이어가기**로 기존 대화를 열어 새 근거를 추가합니다. 새 대화에서는 이전 대화 본문이 섞이지 않으며 직접 저장한 기준은 참고할 수 있습니다.

- 대화 아래의 **판단 기록**에서 지금 근거와 생각을 바꿀 조건을 적고 다시 볼 시점을 정합니다. 시점이 되면 앱 홈에 표시됩니다. **내 기록 → 결과 남기기**에서 이후에 관찰한 사실을 적습니다. **반스와 복기 대화 시작**을 누르면 선택한 기록의 세 문장이 새 대화에 전달됩니다. 앱 밖으로 문자나 전화가 발송되지 않습니다.

## 데이터 처리와 검증 범위

- 로컬 실행은 기기 안에서 Whisper가 음성을 인식하고 한국어 음성 모델이 답변을 읽습니다. 음성 원본을 파일로 저장하지 않습니다. 한국어 이외의 읽기와 일반 서버의 음성 기능에는 브라우저 서비스를 사용하며, 브라우저 설정에 따라 외부 처리가 가능합니다. 공개 시세 조회 시 마켓과 봉 간격을 Binance에 보냅니다.
- 로컬 모델은 같은 대화의 최근 메시지 최대 12개(합계 3,600자), 최근 원칙 최대 8개, 이번 질문과 필요한 시세를 받습니다. Anthropic 모드에서는 현재 메시지, 같은 대화의 최근 메시지 최대 32개, 최근 기억 최대 40개와 도구 결과를 모델 제공자에게 보냅니다. 기억 조회 도구로 다른 저장 항목을 읽을 수도 있습니다.
- 대화 원문은 사용자별로 암호화해 30일 보존 정책으로 주기적으로 정리합니다. 화면에는 최근 메시지 최대 200개가 복원됩니다. 별도 저장한 기준과 판단 기록(최대 200개)은 직접 삭제할 때까지 남습니다. 복기에 사용한 대화까지 지우려면 대화도 삭제합니다.
- `npm run dev`와 단일 HTML은 제한된 연습 모드입니다. 비공개 대화를 제외한 대화와 기록을 현재 브라우저에 저장합니다. 오프라인 파일은 시세를 조회하지 않습니다.
- `python3 -B apps/server/test/partner_server.py`는 테스트용 응답과 실제 앱·서버로 사용자별 기록을 확인합니다. `python3 -B apps/server/test/partner_local.py`는 한국어 합성 음성, Chromium의 가상 마이크, 로컬 음성 인식, 실제 로컬 언어 모델, 음성 재생과 중단을 확인합니다. 두 테스트 모두 앱 빌드와 Python Playwright가 필요합니다. 시스템 Chromium을 쓰면 `CHROME_PATH`로 경로를 지정합니다. 두 번째 테스트는 ffmpeg로 합성 음성을 변환하고 로컬 모델을 준비한 뒤 격리된 임시 계정을 생성합니다. `BANNS_TEST_OUTPUT`으로 합성 대화 결과의 저장 위치를 지정할 수 있습니다.
- 이 테스트는 실제 사용자 경험, 물리 마이크의 인식률, 이동통신망이나 실계좌의 운영 품질을 증명하지 않습니다. 생성한 답변에 사실과 다른 설명이 있을 수 있습니다.

[공개 현물 조회 결과](evidence/partner-spot.json)는 검사 당시의 스냅샷입니다. 저장소 루트에서 `node --import tsx apps/server/scripts/spot-sample.ts`로 다시 조회할 수 있습니다. 마감 봉이 오래됐거나 누락되면 해당 마켓은 결과에서 제외하고 실패 코드를 반환합니다. 로그인, 개인 포지션, 실제 매매 내역은 검증하지 않습니다.

## 음성 대화 실행 기록

[실행 결과](evidence/partner-voice.json) · [대화 화면](evidence/partner-voice.png) · [합성한 답변 음성](evidence/partner-reply.wav)

한국어 합성 질문 한 문장을 Chromium의 가상 마이크로 입력했습니다. 로컬 Whisper가 인식하고 Qwen3 1.7B가 답변한 뒤 한국어로 재생했습니다. 재생을 끊고 마이크를 다시 열고, 페이지를 새로고침해 대화를 이어가는 단계까지 확인했습니다. 이 질문의 가격 움직임은 테스트용 발화에 들어 있던 표현입니다. 이 대화에서 시세를 별도로 조회하지 않았습니다.

이 실행에서는 음성 입력 시작부터 인식 결과까지 17.7초, 모델 응답까지 추가로 15.4초, 답변 음성 수신까지 7.5초가 걸렸습니다. 한 번의 CPU 측정 결과이며 평균이나 보장 속도가 아닙니다. 초기 실행에서 응답 시간 초과와 종목명 오인식도 있었습니다. 4B 모델과 실제 마이크를 사용하는 환경은 별도 검증이 필요합니다.

## 외부 구성 요소

[Qwen3 1.7B](https://huggingface.co/unsloth/Qwen3-1.7B-GGUF)와 [4B Instruct](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF), [llama.cpp](https://github.com/ggml-org/llama.cpp), [Whisper small](https://huggingface.co/ggerganov/whisper.cpp), [pywhispercpp](https://github.com/absadiki/pywhispercpp), [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), [Mimic3 한국어 KSS](https://github.com/MycroftAI/mimic3-voices/tree/master/voices/ko_KO/kss_low)를 별도로 받습니다. 각 구성 요소의 라이선스와 재배포 조건이 적용됩니다.

## Local setup in English

On x86-64 Linux with Node 24, Python 3.11.4+ with venv, libcurl and curl, run `npm ci` then `npm run partner:local`. Initial setup downloads the model and speech packages. Use the terminal invite at [Banns](http://127.0.0.1:8788/) and save your private sign-in key. Back up the generated local.key separately from the database. Chat and Korean speech run locally. The public candle check sends symbols and intervals to Binance. CPU response times vary. On other platforms, set a persistent `BANNS_DATA_KEY` and either `ANTHROPIC_API_KEY` or a loopback `BANNS_LOCAL_PORT` and `BANNS_LOCAL_MODEL` in apps/server/.env. Run `npm run partner:invite` and `npm run partner`. Cloud model charges may apply.
