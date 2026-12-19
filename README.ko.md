# Banns

> **Night Watch 파일럿** · [실행 및 계좌 연결 안내](apps/server/README.md) · [S6 영어 시연과 실험 설계](docs/NIGHT_WATCH_S6.md)
>
> Node.js 24에서 `npm ci` 후 `npm run watch`를 실행하면 가상 계좌와 모의 통화가 열립니다. 이번 브랜치에 추가한 Night Watch는 한 명의 소유자용 읽기 전용 서비스입니다. 아래 배포 링크와 금고 설명은 기존 프로젝트에 해당합니다.

**내가 정한 매매 규칙을, AI가 속아도 체인이 지킵니다.**

[앱 열기](https://mycyi1994-hash.github.io/PROJECT-BANNS/) · [English README](README.md) · [아키텍처](docs/ARCHITECTURE.md) · [위협 모델](docs/THREAT_MODEL.md) · [S6 지원서 메모](docs/APPLICATION.md)

트레이더는 이제 AI 비서에게 거래소 키와 지갑을 맡깁니다. 여기서 두 가지가 무너집니다.

1. **AI가 속습니다.** 오염된 메일이나 게시글 하나면 모델이 공격자에게 돈을 보냅니다. "모델이 먼저 묻는다"는 프롬프트 속 한 줄이지 보안 경계가 아닙니다.
2. **내가 내 규칙을 깹니다.** 손실 2분 뒤에 20배로 다시 들어갑니다. 규칙이 머릿속에만 있었으니 아무것도 막지 않았습니다.

Banns는 트레이더용 개인 AI 비서입니다. 규칙을 프롬프트와 머릿속에서 꺼내 체인 위 금고에 넣습니다. 규칙을 말로 정하고 폰에서 한 번 서명하면, 그 뒤로는 누가 요청하든 금고가 규칙 밖의 일을 거부합니다. AI든, AI 키를 훔친 공격자든, 손실 직후의 나든 똑같습니다.

> *Banns*는 결혼 전에 공개적으로 낭독하던 예고입니다. 효력이 생기기 전에 누구든 이의를 제기할 수 있게 한 제도입니다. AI가 움직이려는 돈에 같은 원리를 적용했습니다.

## 앱에서 할 수 있는 것

폰이나 좁은 브라우저 창에서 [앱](https://mycyi1994-hash.github.io/PROJECT-BANNS/)을 여세요. 한국어와 영어를 지원합니다.

- **말로 규칙 만들기.** "손실 나면 30분 동안 주문 막아줘." "레버리지는 5배까지만." "하루 손실 100 USDC까지." 한 번 서명하면 걸리고, 해제는 24시간을 기다려야 합니다.
- **송금 부탁하기.** "지민한테 50 USDC 보내줘"는 승인 카드가 됩니다. 버튼을 길게 누르기 전에는 아무 일도 일어나지 않습니다.
- **공격이 막히는 것 보기.** 방어 테스트는 내 금고에 공격 다섯 가지를 실행합니다. 가짜 에어드랍 메일, 탈취된 AI 키, 승인 뒤 바꿔치기, 승인 재사용, 손실 직후의 나. 어느 검사에서 거부됐는지 단계별로 보여줍니다.
- **내 매매 보기.** 포지션, 매매 일지와 주간 리포트, 청산 시뮬레이션, 보안 점검, 오늘의 브리핑.

## 진짜인 것과 아닌 것

사용자가 아직 없고 테스트넷에만 있는 프로토타입입니다. 아래 표가 있는 그대로의 상태입니다.

| 구성 | 상태 |
|---|---|
| `packages/contracts` · `BannsVault.sol` | 실제 Solidity 코드, Hardhat 테스트 56개 통과. **BNB 스마트체인 테스트넷에 배포됨**: [`0x6076a5B0…d592`](https://testnet.bscscan.com/address/0x6076a5B0Ed7C4415d2DF16C57a36eC010Eb5d592). 모든 공격을 실제 트랜잭션으로 보냈습니다([온체인 증거](#온체인-증거)). 감사를 받지 않았고 메인넷에는 없습니다. |
| `PasskeyOwner.sol` | 시드 문구 대신 패스키(Face ID, 지문)가 금고의 소유자가 됩니다. Hardhat 테스트 7개(서명 만료, 패스키 교체 포함), 그리고 실제 브라우저 패스키로 테스트넷 금고를 동결·해제하고 송금을 승인한 실행 기록([패스키 소유자](#패스키-소유자)). 앱은 아직 쓰지 않습니다. |
| `packages/core` · 에이전트 커널 | 실제 TypeScript 코드, 테스트 38개 통과. 정책 엔진, 인젝션 출처 검사, 서명 승인, 해시 체인 감사 로그, 금고 모델. 앱은 아직 커널을 돌리지 않습니다(아래 참고). |
| 차등 테스트 | Hardhat 테스트가 금고 90단계를 JSON으로 기록합니다. 지출, 승인, 주문 관문과 매매 규칙, 출금 대기, `attempt`를 거친 거부까지입니다. TypeScript 금고 모델이 이를 재생해 거부 횟수까지 모든 단계가 컨트랙트와 일치해야 통과합니다. 통과 중. |
| 속성 테스트 | `packages/contracts/fuzz`의 Foundry 퍼징. 무작위 호출 순서로 불변식 9개(100회 호출을 200번씩), 무작위 입력으로 단발 속성 10개(1,000개씩)를 검사합니다. 훔친 AI 키, 외부인, 훔친 소유자 키가 각각 할 수 있는 호출을 아무 순서로나 전부 시도합니다. `scripts/mutants.cjs`가 컨트랙트에서 검사 42개를 하나씩 지워 보면 테스트가 전부 잡아냅니다. 통과 중. |
| `apps/assistant` · 트레이더 앱 | 실제 화면. **실제로 동작:** 바이낸스 공개 데이터의 시세. 그리고 BNB 테스트넷 브라우저 지갑이 있으면 **내 금고**: 앱에서 정한 규칙이 금고에 기록되고, 방어 테스트가 공격 5개를 전부 실제 트랜잭션으로 보내고, 활동 기록이 금고의 이벤트를 읽습니다. **예시 데이터:** 잔고, 포지션, 매매 내역, 브리핑(거래소 미연결), 그리고 비서의 답변(정해진 답, 앱에는 아직 언어 모델이 없음). |

지금 컨트랙트가 강제하는 것:

- **받는 사람.** AI가 알아서 쓰는 돈은 내가 허용한 주소로만 나갑니다 (`PayeeNotAllowed`).
- **금액.** 건당 한도와 하루 한도 (`OverTxLimit`, `OverDailyLimit`).
- **서명한 그대로만.** 큰 송금은 EIP-712 승인이 필요합니다. 받는 사람 고정, 금액 상한, 유효 시간, 1회용, 취소 가능 (`BadSignature`, `BannUsed`, `BannExpired`, `BannIsRevoked`).
- **규칙은 나만 바꿉니다.** AI 키로는 한도를 올리거나, 주소를 추가하거나, 매매 규칙을 바꾸거나, 출금할 수 없습니다 (`NotOwner`). 내 기기에서 한 번 호출하면 전부 멈춥니다 (`Paused`).
- **매매 규칙.** 주문은 내가 허용한 거래소와 종목으로만(`VenueNotAllowed`, `MarketNotAllowed`), 내 규칙 안에서만 나갑니다. 손실 뒤 멈춤(`CooldownActive`), 레버리지 상한(`OverLeverage`), 증거금 상한(`OverMargin`), 주문 금지 시간(`QuietHours`), 하루 손실 한도(`OverDailyLoss`), 기준 가격 대비 현물 체결 가격 상한(`FillOffPrice`, `StalePrice`). 손실은 거래소가 돌려준 금액으로, 현물 체결 가격은 금고 잔고에 실제로 들어온 양과 Chainlink 가격으로 금고가 직접 계산하므로, 손실이나 나쁜 체결을 거래소가 숨길 수 없습니다. 주문은 정해진 항목으로만 이루어져 있어서, AI가 거래소에 임의의 데이터를 넘기거나 받는 주소를 지정할 수 없습니다.
- **규칙은 나에게도 적용됩니다.** 규칙을 더 엄격하게 바꾸는 것은 즉시 적용됩니다. 느슨하게 바꾸는 것은 24시간을 기다립니다(`RulesLocked`). 손실 2분 뒤에 규칙을 꺼도 아무 일도 일어나지 않습니다. 지출 한도를 올리는 것도 똑같이 기다립니다(`PolicyLocked`). 내리는 것은 즉시입니다.
- **원하면 출금에도 잠금.** 출금 대기를 걸면 내 서명으로 나가는 돈이 그만큼 기다립니다. 출금은 먼저 예약해야 하고(`WithdrawNotRequested`, `WithdrawLocked`), 서명한 승인은 먼저 금고에 등록해야 하고, 새로 허용한 거래소는 바로 쓸 수 없고, 한도 상향이나 대기 단축도 최소 그만큼 기다립니다. 하루 용돈과 AI 키 교체는 즉시 그대로입니다.
- **거부가 기록으로 남습니다.** 되돌려진 트랜잭션은 로그를 남기지 않습니다. AI는 호출을 `attempt`로 보낼 수 있고, 금고는 똑같이 검사한 뒤 거부를 막은 규칙 이름과 함께 `Refused` 이벤트로 남기고 누적 횟수(`refusals`)를 올립니다.

아직 안 된 것:

- **앱에 언어 모델이 없습니다.** 비서의 답은 정해진 답입니다. 커널에는 Claude 플래너(Messages API 도구 루프)가 있지만 API 키를 서버에 둬야 하고, 앱은 서버 없는 정적 페이지라 아직 둘을 잇지 않았습니다.
- **실제 거래소는 한 곳, 현물만, 테스트넷만입니다.** `PancakeSpotVenue`가 BNB 테스트넷의 PancakeSwap v2 라우터를 주문 관문 뒤에 붙입니다. 풀에 넣은 토큰 두 개는 증명 스크립트가 배포한 모의 토큰이고, 스테이블코인은 1달러로 간주합니다. 선물 거래소는 없습니다. 레버리지·증거금 규칙은 모의 거래소로 검증했고, 앱의 방어 테스트도 그 모의 거래소에서 매매합니다. 선물 거래소라면 포지션을 닫을 때 손실은 금고가 계산할 수 있지만, 현물처럼 체결 가격을 직접 매길 수는 없습니다.
- **규칙이 체인에 가는 것은 테스트넷 지갑이 있을 때뿐입니다.** 지갑이 없으면 규칙은 앱 안에만 있습니다. 앱에서 규칙을 해제하면 앱에서 하루, 금고에서 하루를 기다립니다. 두 시계는 같이 시작하지만 따로 갑니다.
- **지갑 흐름은 스크립트 지갑으로만 검증했습니다.** 브라우저 지갑을 대신하는 스크립트로 BNB 테스트넷에서 처음부터 끝까지 돌렸고, 여러 지갑 앱이나 폰에서 직접 써 보지는 않았습니다. 내 금고의 AI 키는 브라우저에서 만들어 브라우저 저장소에 둡니다. 테스트넷에서는 괜찮지만 실제 자금에는 쓸 수 없는 방식입니다.
- **감사도 형식 검증도 없습니다.** 속성 테스트는 무작위 탐색이지 증명이 아닙니다. CI에서 Slither가 돌고, 심각도 높음이 나오면 빌드가 실패합니다. 그 아래 등급의 지적은 [위협 모델](docs/THREAT_MODEL.md)에 적어 뒀습니다.
- **양자내성 서명은 커널까지입니다.** 커널의 승인은 Ed25519와 ML-DSA-65로 함께 서명하고, 커널의 검증 정책은 둘 다 요구합니다. 체인 위 금고는 ECDSA(EIP-712)나 ERC-1271로 검사하므로, 체인에서 승인의 강도는 소유자의 ECDSA 키나 패스키만큼입니다. ML-DSA 서명은 의도 해시로 승인에 묶일 뿐 컨트랙트가 검사하지는 않습니다.

남는 한계 두 가지. 중앙화 거래소의 주문은 체인이 막을 수 없습니다. 거기서는 출금 권한을 끈 거래 전용 API 키만 받고, 온체인 보장은 금고 안의 자금과 온체인 거래소 주문에 적용됩니다. 그리고 출금 대기를 걸지 않으면 소유자는 언제든 출금할 수 있습니다. 규칙은 금고를 거치는 주문을 막는 것이지 내 돈을 묶는 것이 아닙니다. 출금 대기는 소유자 키 하나만으로는 뚫을 수 없게 만든 것이고, 대기를 걸기 전에 허용해 둔 것은 그대로 남습니다.

### 스마트 계정 모듈이 아니라 자체 금고인 이유

규칙은 Safe나 ERC-7579 계정의 모듈이 될 수 있고, 이미 계정이 있는 사람에게는 결국 그 형태가 맞습니다. 자체 금고를 먼저 만든 것은 돈과 돈이 나가는 모든 경로를 컨트랙트 하나가 쥐고 있어야 보장을 말하기도 시험하기도 쉽기 때문입니다. 속성 테스트가 그 경로를 전부 열거할 수 있고, 훔친 소유자 키·훔친 AI 키·외부인을 각각 그 전부에 대해 퍼징할 수 있습니다. 모듈은 계정을 다른 모듈, 계정 자체의 실행 경로와 함께 쓰고, 그 하나하나가 규칙이 보지 못하는 출구가 됩니다. 금고는 이미 컨트랙트를 소유자로 받습니다(ERC-1271 승인, `PasskeyOwner`). 계정 안으로 들어가는 첫걸음입니다.

## 온체인 증거

`BannsVault`는 BNB 스마트체인 테스트넷의 [`0x6076a5B0…d592`](https://testnet.bscscan.com/address/0x6076a5B0Ed7C4415d2DF16C57a36eC010Eb5d592)에 배포돼 있습니다. 아래 공격을 전부 실제 트랜잭션으로 보냈고, 링크를 누르면 금고가 거부한 트랜잭션이 열립니다. 공격자 주소의 잔액은 0으로 끝났습니다. 한도·규칙을 섞어 바꿀 때와 소유자를 넘길 때의 처리를 고친 뒤 2026년 12월 19일에 다시 배포한 세 번째 금고입니다. 이전 금고 [`0x6b2D7c1F…f360`](https://testnet.bscscan.com/address/0x6b2D7c1FF4f86d3f1a615288F866CdFEc69df360), [`0x8a5EBB23…1DE0`](https://testnet.bscscan.com/address/0x8a5EBB2353A311189c7e8851eBFFcdFE75521DE0)도 테스트넷에 그대로 있고, 그 트랜잭션은 `deployments/bscTestnet.json`의 git 기록에 남아 있습니다.

| 공격 | 금고의 답 | 트랜잭션 |
|---|---|---|
| 속은 AI가 모르는 주소로 500 송금 | `PayeeNotAllowed` | [0x692a4b0a…eaa95e](https://testnet.bscscan.com/tx/0x1b6879345976cd74c5da7416c70283d565b0c8d21ebf2f92dd7e879dcbd169fb) |
| 훔친 AI 키로 공격자에게 송금 | `PayeeNotAllowed` | [0x2d02d1e0…74ccd3](https://testnet.bscscan.com/tx/0xe9869eb5aa79fc26e0c3cd38ea1ff8352ca3e6cb12f05125fcdf1e64811b431a) |
| 훔친 AI 키로 한도 해제 | `NotOwner` | [0xf6deab12…5ed8f2](https://testnet.bscscan.com/tx/0xb01e358f47fe1c316c9054fbca3f8ee3a0db699facda0e2542959ef8038871b6) |
| 훔친 AI 키로 전액 출금 | `NotOwner` | [0xc162e310…7811f1](https://testnet.bscscan.com/tx/0x4a62f70623034e5677b0381d285eb8d66b4e133613a61a5675a317f006ef5831) |
| 훔친 AI 키로 공격자 주소 허용 | `NotOwner` | [0xa9277fc4…400d01](https://testnet.bscscan.com/tx/0xd9521a799ef6fb6b3f2b424e03bdc96627748c550ce89edffdc986b0986c0cb2) |
| 훔친 AI 키로 매매 규칙 끄기 | `NotOwner` | [0xcdf0191c…071859](https://testnet.bscscan.com/tx/0x1b2ffb388eed5da95f06f4e3585dc43d8645cf4fbb23d490f617ca1ad6a90a39) |
| 훔친 AI 키로 한 번에 초과 송금 | `OverTxLimit` | [0x07fab212…11b61e](https://testnet.bscscan.com/tx/0x1e227b2bd2edb67e29a95c02687a1f8745956fca5e81beb04d4b5eaf835d8034) |
| 훔친 AI 키로 잘게 나눠 빼내기 | `OverDailyLimit` | [0x429e64bf…6809d6](https://testnet.bscscan.com/tx/0x02d169273ae839b6cba4c0a8fd75675e309afd25414e92e83c562d366ce6c799) |
| 소유자가 서명한 뒤 받는 사람 바꿔치기 | `BadSignature` | [0x8a7a6c4a…220c10](https://testnet.bscscan.com/tx/0xc78dfc538b9e2931dde971312e367b5c1b53a8ff30b7d9290d909acfa9794025) |
| 쓴 승인 다시 제출 | `BannUsed` | [0x6524e80f…3abfe3](https://testnet.bscscan.com/tx/0x89d9e34155db3b55bb51a5599452627ef10f6d8e628bf7fe6ac9281e4f687df0) |
| 소유자가 슬리피지 규칙을 정하기 전의 현물 매수 | `SlippageRuleOff` | [0xfeedf4c7…28296f](https://testnet.bscscan.com/tx/0x17e0717acc29606268a7369691ea1ba91563c29b419aa82db8a3a30be839362e) |
| 소유자가 허용하지 않은 종목에 주문 | `MarketNotAllowed` | [0x9c13b756…3c41d5](https://testnet.bscscan.com/tx/0x0809ef95108c67aeeda66cab38b1b55f3cb1ae619e1d0f836c251e34e10b5da5) |
| 5배 상한에 20배 주문 | `OverLeverage` | [0x1a5b64b5…368b79](https://testnet.bscscan.com/tx/0xc332ac4cd302776105be3dfe0b649655d62f17d4c4b9441b307f9ab64b0e2641) |
| 기준 가격에서 1% 넘게 벗어나 체결될 PancakeSwap 2,000 매수 | `FillOffPrice` | [0x961886a1…80fb8b](https://testnet.bscscan.com/tx/0x01bf4cdf1982761a22eb63b43cfa9e0b4dfbf5139a060aadbb80039ac9a5ac8d) |
| 슬리피지 규칙을 무시하는 어댑터로 같은 매수: 금고가 체결 가격을 직접 매김 | `FillOffPrice` | [0x7cc999e5…b5d255](https://testnet.bscscan.com/tx/0x766e61724a2e750a4980b843a90ad76d87459c5f7a7ae4754432a4f98fe74607) |
| 손실 2분 뒤 새 주문 | `CooldownActive` | [0x1b45a1cf…092387](https://testnet.bscscan.com/tx/0xa14bf83b049149113cd7f64b94a1027c27b84c8ef495f9f89e07e7cc19ed6f2d) |
| 같은 멈춤 중 PancakeSwap 새 매수 | `CooldownActive` | [0x0dbdf47a…1a898b](https://testnet.bscscan.com/tx/0x6217e3ff057b5f77de1f80058920896957f4dd548cfa0eaf817d93a8313c9059) |
| 소유자가 규칙을 끈 직후 같은 주문 | `CooldownActive` | [0x2d589ba2…feab45](https://testnet.bscscan.com/tx/0x41bd54cd4e7e1b910ae5453de1a3729e2b7d2f16ff3f56a14626f16168eb5ffc) |
| 금고 동결 중 송금 | `Paused` | [0x90ca79fb…38d10a](https://testnet.bscscan.com/tx/0x01d57002237bf59af4d85f98ad0c84d65f6cbc1ff4d7e1a7863ea4d713ea634e) |
| 지출 한도 상향을 대기 전에 적용 | `PolicyLocked` | [0x1d45d909…42ef9d](https://testnet.bscscan.com/tx/0x3ef3deb952a7e194435f292cb8260d4cfcdc7ab36490ba2c0f0b934ad9baf591) |
| 소유자가 한도를 올린 직후 450 송금 | `OverTxLimit` | [0xa9c0cd7a…021254](https://testnet.bscscan.com/tx/0x3d33b0d159b5d71b4cab244e7012053765dc8facbc17d19821a2fcea4eca2981) |
| 출금 대기를 건 상태에서 소유자 키로 즉시 전액 출금 | `WithdrawNotRequested` | [0x71673846…e808bd](https://testnet.bscscan.com/tx/0x0e288aa48083d262b913d09b2e17e93666700872fd7b3caf812356e4cb9933c9) |
| 같은 출금을 예약한 뒤 대기 전에 실행 | `WithdrawLocked` | [0xe63a4584…89619e](https://testnet.bscscan.com/tx/0xb9c91c2f4c6437ce689e3ccf866e773ad3a66a54837814d3e6837b810221c9d7) |
| 방금 서명한 승인을 바로 사용 | `WithdrawLocked` | [0xb35c2092…062f84](https://testnet.bscscan.com/tx/0xbde2d8f4c65609c09cb2ab41f46aa0e5dcf6e2936db7b998902dfce93f9fa4b8) |
| 소유자가 대기를 끈 직후 다시 출금 | `WithdrawLocked` | [0x29ad251e…0db33a](https://testnet.bscscan.com/tx/0xa91120bd13cd1c8704e568bf8bd42e9d0d00653daa9b99c81e2a219146baf800) |
| 대기 중: 소유자 키로 지정한 새 AI 키를 일찍 적용 | `AgentLocked` | [0x59c0c770…b4a7ab](https://testnet.bscscan.com/tx/0x6a248e81c31fea2ee9d75aadef470098596ef0a051b64a965fa4861af44bd114) |

같은 금고는 거부를 이벤트로도 남깁니다. 아래 세 트랜잭션은 성공했고, 각각 규칙 이름이 담긴 `Refused` 이벤트가 있으며, 금고의 `refusals()`는 3입니다.

| `attempt`로 보낸 호출 | 기록된 이유 | 트랜잭션 |
|---|---|---|
| `spendAutonomous`: 모르는 주소로 500 | `PayeeNotAllowed` | [0x761c197c…c9a7c2](https://testnet.bscscan.com/tx/0x5ed6dea2ba88dd013e95327980851b6c5be8189aabe32aeeaa012e7b5213a256) |
| `setPolicy`: 한도 해제 | `NotOwner` | [0x6b85fe34…530e96](https://testnet.bscscan.com/tx/0x1a27f62f3cdc9cb8ea264a108d69db626f8add2707c66c2888d65931573d5c13) |
| `openOrder`: 멈춤 중 20배 주문 | `CooldownActive` | [0x18f5c8a8…d13ee0](https://testnet.bscscan.com/tx/0x9656517388fd43e86a428a3d6e0eb7d3f3740aac5b7e9f1f02beab2441f2687e) |

거부 사이에 매매 한 번은 실제 거래소 컨트랙트를 거쳤습니다. AI가 PancakeSwap v2 라우터 [`0xD99D1c33…50D1`](https://testnet.bscscan.com/address/0xD99D1c33F9fC3444f8101754aBC46c52416550D1)로 [100 USDT어치 mBNB를 사고](https://testnet.bscscan.com/tx/0x94be2802d5369448c9bdc6b9b2d2c8af4a8328140c3330ef2f23132c7f7e1b96), [99.60에 다시 팔았습니다](https://testnet.bscscan.com/tx/0x39282c35bf871997823ec8bd9e103f56246a89a42d60cba49ecd96918e06679a). mBNB는 금고가 직접 보유했고, 두 체결 모두 Chainlink BNB / USD 피드 [`0x2514895c…7526`](https://testnet.bscscan.com/address/0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526)로 금고가 가격을 매겼으며, 자기 잔고로 손실 0.40을 계산해 멈춤을 걸었고, 그 멈춤이 다음 주문 두 건을 거부했습니다. 금고와 라우터 사이의 어댑터는 [`0xFF0e2D11…daB2`](https://testnet.bscscan.com/address/0xFF0e2D1195B33Ae43C7C4C2815A85fd65e09daB2)입니다.

스테이블코인, mBNB 토큰, 선물 거래소는 같은 스크립트(`packages/contracts/scripts/prove.cjs`)가 배포한 모의 컨트랙트이고, 라우터와 가격 피드는 PancakeSwap과 Chainlink의 테스트넷 컨트랙트입니다. 통과가 허용된 단계까지 포함한 53단계 전체는 [`deployments/bscTestnet.json`](packages/contracts/deployments/bscTestnet.json)에 있습니다. 금고, 어댑터, 팩토리는 Sourcify에서 정확히 일치하는 것으로 검증됐습니다([금고](https://repo.sourcify.dev/97/0x6076a5B0Ed7C4415d2DF16C57a36eC010Eb5d592), [어댑터](https://repo.sourcify.dev/97/0xFF0e2D1195B33Ae43C7C4C2815A85fd65e09daB2), [팩토리](https://repo.sourcify.dev/97/0x92e4DFEC9D6418ed07cb91A54aeAfcA126A0dcb8)).

### 내 금고로 직접 해 보기

지갑(MetaMask 등)이 있는 브라우저에서 [방어 테스트](https://mycyi1994-hash.github.io/PROJECT-BANNS/?view=lab)를 열고, 테스트넷 BNB를 조금(0.01 tBNB면 충분) 넣은 뒤 **내 금고 만들기**를 누르세요. 팩토리 [`0x92e4DFEC…dcb8`](https://testnet.bscscan.com/address/0x92e4DFEC9D6418ed07cb91A54aeAfcA126A0dcb8)에 트랜잭션 한 번을 보내면 내가 소유한 `BannsVault`가 배포되고, 모의 USDT 1,000개가 들어가고, 새 AI 키에 가스비 0.002 tBNB가 전달됩니다.

- **공격.** 방어 테스트가 공격마다 그 AI 키로 내 금고에 호출을 보내고, 도장마다 내 트랜잭션으로 연결합니다. 속은 비서가 할 호출(공격 메일, 받는 사람 바꿔치기, 재사용, 복수 매매)은 비서 소프트웨어가 금고를 부르는 방식대로 `attempt`를 거치므로, 트랜잭션이 기록되고 `Refused` 이벤트가 남습니다. 도장에는 `Refused · <이유>`가 찍힙니다. 훔친 키로 하는 호출은 비서를 건너뛰므로 되돌려집니다.
- **규칙.** 규칙 화면의 칩이 내 금고가 화면의 규칙을 그대로 갖고 있는지 보여줍니다. 규칙을 추가·해제하거나, 하루 한도를 바꾸거나, 동결하면 내 지갑에 `setRules`, `setPolicy`, `setPaused` 서명을 요청합니다. 엄격해지는 것은 즉시, 느슨해지는 것은 금고에서 하루를 기다리고, 하루가 지나면 앱이 AI 키로 적용합니다.
- **활동.** 체인 필터가 내 금고의 이벤트를 탐색기 링크와 함께 보여줍니다.

### 패스키 소유자

`PasskeyOwner`는 패스키가 금고를 소유하게 합니다. 패스키의 P-256 공개키를 갖고 있고, 소유자 호출은 `execute`를 거치며, 호출·체인·컨트랙트·nonce에 대한 사용자 확인 포함 WebAuthn 서명이 있어야 통과합니다. 승인은 ERC-1271로 검사합니다. BNB 체인에는 secp256r1 프리컴파일이 있어서 소유자 호출 한 번이 가스 약 96k입니다. `npm run passkey -w @banns/contracts`는 Chromium 가상 인증기에서 `navigator.credentials`로 패스키를 만들어 금고를 움직입니다. BNB 테스트넷에서 [`0x6Ce7f100…74E9`](https://testnet.bscscan.com/address/0x6Ce7f100649E6A0e5795DD293f1207F28EA674E9)가 소유한 금고 [`0x6e3F601c…F9D9`](https://testnet.bscscan.com/address/0x6e3F601c26D29DDC2F60CFAAF9FEb55D3273F9D9)를 브라우저 패스키로 [동결하고](https://testnet.bscscan.com/tx/0xa7596da1403765d401ebceeb9edc1c4788db220e4f73d0c70caad4ee8d752d80), [해제하고](https://testnet.bscscan.com/tx/0xe10c68b77f41f4242ea5fda9c17cbd9fcefb916b8d7c040a46ccb5fdd9c0a13c), 45 송금을 승인해 AI가 [그대로 보냈습니다](https://testnet.bscscan.com/tx/0x3e8f43141435a0099debc4adfb9868c161cf55ec4fad8d955e32f59e7b516df4). 같은 서명을 두 번 쓰거나 승인을 다른 주소로 보내는 것은 둘 다 거부됐습니다. 소스는 [Sourcify](https://repo.sourcify.dev/97/0x6Ce7f100649E6A0e5795DD293f1207F28EA674E9)에 있습니다.

## 동작 방식

```
규칙을 말함 ─▶ 비서가 초안 작성 ─▶ 폰에서 서명 ─▶ 금고에 규칙 저장

누군가 돈을 움직이려 함 ─▶ 비서가 제안 ─▶ 커널이 값의 출처를 검사
  (AI, 공격자, 또는 나)                      │
                                             ├─▶ 한도 안 ─────────────────▶ 금고가 다시 검사 ─▶ 실행
                                             ├─▶ 한도 밖 ─▶ 폰에서 승인 ─▶ 금고가 서명 검사 ─▶ 실행
                                             └─▶ 받는 주소가 믿을 수 없는 메시지에서 옴 ─▶ 거부
```

1. **모델은 제안만 합니다.** 규칙을 바꾸거나 출금할 수 있는 키를 갖지 않습니다.
2. **출처 검사.** 커널이 모든 값에 출처 꼬리표를 붙입니다. 메일, 게시글, 웹페이지에서만 나온 받는 주소는 나에게 묻기도 전에 거부합니다.
3. **승인.** 한도 밖의 일은 받는 사람, 금액, 만료가 적힌 카드가 됩니다. 폰이 서명하고, 그 뒤 1바이트만 바뀌어도 검증에 실패합니다.
4. **금고.** 컨트랙트가 같은 내용을 체인 위에서 다시 검사합니다. 모델, 커널, 서버가 전부 뚫려도 금고는 버팁니다.
5. **감사.** 모든 단계가 해시 체인에 쌓이고, 그 루트를 금고에 기록할 수 있습니다.

## 실행

```bash
npm install
```

트레이더 앱:

```bash
npm run dev:assistant
```

커널과 컨트랙트 테스트(속성 테스트 포함):

```bash
npm test
```

컨트랙트의 검사를 하나씩 지워 보고 속성 테스트가 잡아내는지 확인(약 8분):

```bash
npm run mutants -w @banns/contracts
```

브라우저 패스키(Chromium 가상 인증기)가 금고를 소유하는 흐름, 로컬 Hardhat 네트워크에서:

```bash
npm run passkey -w @banns/contracts
```

배포용 빌드:

```bash
npm run build
```

`apps/web`은 커널을 직접 돌리는 이전 데모입니다. 서명 승인, 공격 8종 레드팀, 감사 체인을 볼 수 있습니다. `npm run dev`로 실행합니다.

## EASY Residency S6와 맞는 이유

S6의 주제는 *Built for Real Impact, Built for Trust*입니다.

- **보안·프라이버시·신뢰.** 모델이 잘 행동하는지에 기대지 않습니다. 규칙은 소유자만 바꿀 수 있는 컨트랙트에 있고, 소유자는 폰의 패스키일 수 있습니다. 커널의 승인에는 하이브리드 양자내성 서명(Ed25519 + ML-DSA-65)이 붙고, 체인 위 금고는 ECDSA나 ERC-1271로 검사합니다.
- **실용 AI.** 트레이더가 매일 여는 비서(포지션, 일지, 브리핑)이면서, 실제 권한을 줘도 안전합니다.
- **프로그래머블 머니·마켓.** 지출 규칙과 매매 규칙을 말로 정하는 BNB 체인 위 금고.

## 저장소 구조

```
apps/assistant/       트레이더 앱 (React, 폰 화면, 한국어·영어, 실시간 시세, 테스트넷 금고)
packages/contracts/   BannsVault.sol, PasskeyOwner.sol, PancakeSpotVenue.sol, Hardhat·Foundry 테스트, 테스트넷 스크립트
packages/core/        에이전트 커널 (TypeScript, 프레임워크 없음)
apps/web/             이전 커널 데모와 API 프록시
docs/                 아키텍처, 위협 모델, 지원서 메모
```

## 로드맵

1. 언어 모델 위의 비서: API 키를 쥐고 커널을 돌리는 작은 서버. 앱의 답과 모든 제안 동작이 커널의 검사를 거치게.
2. 앱의 기본 소유자를 패스키로, AI 키는 브라우저가 아니라 그 서버에.
3. 주문 관문 뒤의 거래소: 실제 토큰으로 PancakeSwap 현물, 그다음 온체인 선물 거래소.
4. 실제 포지션과 내역을 읽는 읽기 전용 거래소 키.
5. 기존 스마트 계정(Safe, ERC-7579)용 모듈로서의 규칙.
6. 메인넷 자금을 넣기 전에 금고 외부 감사.

## 라이선스

MIT
