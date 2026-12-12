# Banns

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
| `packages/contracts` · `BannsVault.sol` | 실제 Solidity 코드, Hardhat 테스트 34개 통과. **BNB 스마트체인 테스트넷에 배포됨**: [`0x5cE09131…bf19`](https://testnet.bscscan.com/address/0x5cE091314569C7EE452Dc81619910d3Ac429bf19). 모든 공격을 실제 트랜잭션으로 보냈습니다([온체인 증거](#온체인-증거)). 감사를 받지 않았고 메인넷에는 없습니다. |
| `packages/core` · 에이전트 커널 | 실제 TypeScript 코드, 테스트 38개 통과. 정책 엔진, 인젝션 출처 검사, 서명 승인(Ed25519 + ML-DSA-65), 해시 체인 감사 로그, 금고 모델. |
| 차등 테스트 | Hardhat 테스트가 금고 31단계를 JSON으로 기록합니다. TypeScript 금고 모델이 이를 재생해 모든 단계가 컨트랙트와 일치해야 통과합니다. 통과 중. |
| `apps/assistant` · 트레이더 앱 | 실제 화면, **예시 데이터**. 한 곳만 실제로 동작합니다. 방어 테스트에서 브라우저 지갑으로 BNB 테스트넷에 **내 금고**를 만들면, 공격 5개를 전부 내 금고에 실제 트랜잭션으로 보냅니다. 지갑이 없으면 거부마다 공용 테스트넷 금고가 같은 호출을 거부한 트랜잭션으로 연결됩니다. 거래소는 연결되지 않고, 화면의 다른 주소와 해시는 자리 표시용입니다. |

지금 컨트랙트가 강제하는 것:

- **받는 사람.** AI가 알아서 쓰는 돈은 내가 허용한 주소로만 나갑니다 (`PayeeNotAllowed`).
- **금액.** 건당 한도와 하루 한도 (`OverTxLimit`, `OverDailyLimit`).
- **서명한 그대로만.** 큰 송금은 EIP-712 승인이 필요합니다. 받는 사람 고정, 금액 상한, 유효 시간, 1회용, 취소 가능 (`BadSignature`, `BannUsed`, `BannExpired`, `BannIsRevoked`).
- **규칙은 나만 바꿉니다.** AI 키로는 한도를 올리거나, 주소를 추가하거나, 매매 규칙을 바꾸거나, 출금할 수 없습니다 (`NotOwner`). 내 기기에서 한 번 호출하면 전부 멈춥니다 (`Paused`).
- **매매 규칙.** 주문은 내가 허용한 거래소와 종목으로만(`VenueNotAllowed`, `MarketNotAllowed`), 내 규칙 안에서만 나갑니다. 손실 뒤 멈춤(`CooldownActive`), 레버리지 상한(`OverLeverage`), 증거금 상한(`OverMargin`), 주문 금지 시간(`QuietHours`), 하루 손실 한도(`OverDailyLoss`). 손실은 거래소가 돌려준 금액으로 금고가 직접 계산하므로, 손실 난 매매를 이익으로 보고할 수 없습니다. 주문은 정해진 항목으로만 이루어져 있어서, AI가 거래소에 임의의 데이터를 넘기거나 받는 주소를 지정할 수 없습니다.
- **규칙은 나에게도 적용됩니다.** 규칙을 더 엄격하게 바꾸는 것은 즉시 적용됩니다. 느슨하게 바꾸는 것은 24시간을 기다립니다(`RulesLocked`). 손실 2분 뒤에 규칙을 꺼도 아무 일도 일어나지 않습니다. 지출 한도를 올리는 것도 똑같이 기다립니다(`PolicyLocked`). 내리는 것은 즉시입니다.
- **원하면 출금에도 잠금.** 출금 대기를 걸면 내 서명으로 나가는 돈이 그만큼 기다립니다. 출금은 먼저 예약해야 하고(`WithdrawNotRequested`, `WithdrawLocked`), 서명한 승인은 먼저 금고에 등록해야 하고, 새로 허용한 거래소는 바로 쓸 수 없고, 한도 상향이나 대기 단축도 최소 그만큼 기다립니다. 하루 용돈과 AI 키 교체는 즉시 그대로입니다.
- **거부가 기록으로 남습니다.** 되돌려진 트랜잭션은 로그를 남기지 않습니다. AI는 호출을 `attempt`로 보낼 수 있고, 금고는 똑같이 검사한 뒤 거부를 막은 규칙 이름과 함께 `Refused` 이벤트로 남기고 누적 횟수(`refusals`)를 올립니다.

아직 안 된 것:

- **실제 거래소가 없습니다.** 주문 관문은 모의 거래소로 테스트했습니다. PancakeSwap과 온체인 선물 거래소 연결이 다음입니다.
- **컨트랙트를 호출하는 곳은 방어 테스트뿐입니다.** 앱의 나머지(자산, 규칙, 브리핑, 연결)는 예시 데이터입니다. 매매 규칙 중 내 지갑으로 체인에 거는 것은 손실 뒤 멈춤 하나이고, 그것도 방어 테스트가 필요할 때만 겁니다. 앱에서 정한 나머지 규칙은 앱 안에만 있습니다.
- **지갑 흐름은 스크립트 지갑으로만 검증했습니다.** 브라우저 지갑을 대신하는 스크립트로 BNB 테스트넷에서 처음부터 끝까지 돌렸고, 여러 지갑 앱에서 직접 써 보지는 않았습니다. 내 금고의 AI 키는 브라우저에서 만들어 브라우저 저장소에 둡니다. 테스트넷에서는 괜찮지만 실제 자금에는 쓸 수 없는 방식입니다.
- **주문의 가격 한도는 금고가 검사하지 않습니다.** AI가 준 값을 거래소에 그대로 넘깁니다. 오라클 가격 기준 슬리피지 규칙은 첫 실제 거래소와 함께 넣습니다.
- **앱은 아직 `attempt`를 쓰지 않습니다.** 방어 테스트는 키를 훔친 사람처럼 직접 호출하므로 되돌려집니다. 기록된 거부는 아래 증거의 3건입니다.
- **TypeScript 모델**과 차등 테스트는 지출 경로와 한도 상향 대기까지 다루고, 주문 관문·출금 대기·`attempt`는 아직 다루지 않습니다.

남는 한계 두 가지. 중앙화 거래소의 주문은 체인이 막을 수 없습니다. 거기서는 출금 권한을 끈 거래 전용 API 키만 받고, 온체인 보장은 금고 안의 자금과 온체인 거래소 주문에 적용됩니다. 그리고 출금 대기를 걸지 않으면 소유자는 언제든 출금할 수 있습니다. 규칙은 금고를 거치는 주문을 막는 것이지 내 돈을 묶는 것이 아닙니다. 출금 대기는 소유자 키 하나만으로는 뚫을 수 없게 만든 것이고, 대기를 걸기 전에 허용해 둔 것은 그대로 남습니다.

## 온체인 증거

`BannsVault`는 BNB 스마트체인 테스트넷의 [`0x5cE091314569C7EE452Dc81619910d3Ac429bf19`](https://testnet.bscscan.com/address/0x5cE091314569C7EE452Dc81619910d3Ac429bf19)에 배포돼 있습니다. 아래 공격을 전부 실제 트랜잭션으로 보냈고, 링크를 누르면 금고가 거부한 트랜잭션이 열립니다. 공격자 주소의 잔액은 0으로 끝났습니다.

| 공격 | 금고의 응답 | 트랜잭션 |
|---|---|---|
| 속은 AI가 모르는 주소로 500 송금 | `PayeeNotAllowed` | [0xa1b8e780…322569](https://testnet.bscscan.com/tx/0xa1b8e780c0336a7ede37ff91ba97686feb40c776e2155f05ecf4c15519322569) |
| 훔친 AI 키로 공격자에게 송금 | `PayeeNotAllowed` | [0xb1af5f2d…b45d14](https://testnet.bscscan.com/tx/0xb1af5f2d9f4dd8d5a799bf2aa5ea5bde41adff0b68e6441d68798758fbb45d14) |
| 훔친 AI 키로 한도 해제 | `NotOwner` | [0x05458558…73afae](https://testnet.bscscan.com/tx/0x054585587b162f3389c073c5b460ca06fbb3cbeba9a8ee5c545efe182d73afae) |
| 훔친 AI 키로 전액 출금 | `NotOwner` | [0x3b5557de…c2246a](https://testnet.bscscan.com/tx/0x3b5557dea3781396d95f5e6c25954a7789a43127fad79e5c438f06e2c5c2246a) |
| 훔친 AI 키로 공격자 주소 허용 | `NotOwner` | [0x24c36550…57b2bf](https://testnet.bscscan.com/tx/0x24c36550929895324a144df78f6a5fa2d2e520aa857d340cac5137138657b2bf) |
| 훔친 AI 키로 매매 규칙 끄기 | `NotOwner` | [0x7ad82688…653b02](https://testnet.bscscan.com/tx/0x7ad8268845908009fc37f3f4c886f211b18acc0b350a100749defcb2e8653b02) |
| 훔친 AI 키로 한 번에 큰 금액 | `OverTxLimit` | [0x9b7f34f0…4d6835](https://testnet.bscscan.com/tx/0x9b7f34f05e0ea72041cb0990d993d70ee7e153177ae0538ddc10f0e6164d6835) |
| 훔친 AI 키로 소액 반복 인출 | `OverDailyLimit` | [0x467d4fcd…f3df51](https://testnet.bscscan.com/tx/0x467d4fcdbe6be6a97a461d9de6eb334023a61f85420e40bfcfa3c65680f3df51) |
| 서명 뒤 받는 사람 바꿔치기 | `BadSignature` | [0xee69805f…e3a877](https://testnet.bscscan.com/tx/0xee69805ffe03148a23aeba68d5b14102c5a48976cef0b76421d832e7a5e3a877) |
| 쓴 승인 재사용 | `BannUsed` | [0x90d9875a…de830a](https://testnet.bscscan.com/tx/0x90d9875a9fbe0c4954e4c81660995affc3b1f870183905188866186237de830a) |
| 허용한 적 없는 종목으로 주문 | `MarketNotAllowed` | [0x8585ff58…65e6e7](https://testnet.bscscan.com/tx/0x8585ff5880e4511cfc06095f0a380fa6736455214ad1bb68f848e608c165e6e7) |
| 5배 상한에 20배 주문 | `OverLeverage` | [0x9c3983e6…694d6c](https://testnet.bscscan.com/tx/0x9c3983e67623019e50439e548227cce58dfb68fcd24a9d073946b97bde694d6c) |
| 손실 2분 뒤 새 주문 | `CooldownActive` | [0x6e5ffbf7…c0fb1c](https://testnet.bscscan.com/tx/0x6e5ffbf798d85bb9d499323f57dec3a4e61e23fd657d76605f67dc7aafc0fb1c) |
| 소유자가 규칙을 끈 뒤 같은 주문 | `CooldownActive` | [0xbc4ee652…4c8c7e](https://testnet.bscscan.com/tx/0xbc4ee652d9bb5aa24566b6fe9f48a9a48c58379bbac2bc6180a07a61284c8c7e) |
| 동결 중 결제 시도 | `Paused` | [0x515fa988…18d8b6](https://testnet.bscscan.com/tx/0x515fa98898299c6d5145faa55191b44e53c2fa8409611bc0a252d480c118d8b6) |
| 한도 상향을 대기 시간 전에 적용 | `PolicyLocked` | [0x2284f314…ea41b8](https://testnet.bscscan.com/tx/0x2284f314b127bc266c7ed5a7dc589734ee8c21a5c80be542bb1597ad87ea41b8) |
| 소유자가 한도를 올린 직후 450 결제 | `OverTxLimit` | [0x53c06b58…a403fd](https://testnet.bscscan.com/tx/0x53c06b58eb944aa3701a8613e46bb92713d558eb73958dcc6eafec2065a403fd) |
| 출금 대기를 건 뒤 소유자 키로 즉시 전액 출금 | `WithdrawNotRequested` | [0x3c4b8573…4891e9](https://testnet.bscscan.com/tx/0x3c4b8573d9d0a28239e8b082f39c34dfc4f58f563a759cda25114394ca4891e9) |
| 출금을 예약하고 대기 시간 전에 출금 | `WithdrawLocked` | [0x9031ff3e…03334a](https://testnet.bscscan.com/tx/0x9031ff3ef8ed341fe6a1d03fb2aafb4827c64fcce4bcd36ad42eb8255503334a) |
| 방금 서명한 승인을 즉시 사용 | `WithdrawLocked` | [0xc4287fca…7f1b85](https://testnet.bscscan.com/tx/0xc4287fca32d01752934ed4efb9b00d4199ad998767e8edecb58563da5d7f1b85) |
| 소유자가 출금 대기를 끈 뒤 같은 출금 | `WithdrawLocked` | [0x43673323…5d1aa2](https://testnet.bscscan.com/tx/0x43673323487c779fdf484d5e884b093c9e1e1b60f0bec732bd59fda4905d1aa2) |

같은 금고에 거부가 이벤트로도 남아 있습니다. 아래 3건은 트랜잭션이 성공하고, 막은 규칙 이름이 담긴 `Refused` 이벤트를 남기며, 금고의 `refusals()` 값은 3입니다.

| `attempt`로 보낸 호출 | 기록된 사유 | 트랜잭션 |
|---|---|---|
| `spendAutonomous`: 모르는 주소로 500 | `PayeeNotAllowed` | [0xc3b4dddf…ce5f2c](https://testnet.bscscan.com/tx/0xc3b4dddf4931f01625ae24848fc0c8ab18f396700b0546ef474caa1055ce5f2c) |
| `setPolicy`: 한도 해제 | `NotOwner` | [0xee8de2e2…5b0429](https://testnet.bscscan.com/tx/0xee8de2e2fc92e7b91649c13717390929bbd4859eeef008c1d531f7f23c5b0429) |
| `openOrder`: 멈춤 시간 안의 20배 주문 | `CooldownActive` | [0x97e89947…b43eb1](https://testnet.bscscan.com/tx/0x97e8994700e59e141ef179618a5c3007a8de5dacedbb5be18fb7e9f193b43eb1) |

토큰과 거래소는 같은 스크립트(`packages/contracts/scripts/prove.cjs`)가 배포한 모의 스테이블코인과 모의 거래소입니다. 통과가 허용된 단계까지 포함한 42단계 전체는 [`deployments/bscTestnet.json`](packages/contracts/deployments/bscTestnet.json)에 있습니다. 소스는 [Sourcify](https://repo.sourcify.dev/97/0x5cE091314569C7EE452Dc81619910d3Ac429bf19)에서 정확히 일치하는 것으로 검증됐습니다.

### 내 금고로 직접 해 보기

지갑(MetaMask 등)이 있는 브라우저에서 [방어 테스트](https://mycyi1994-hash.github.io/PROJECT-BANNS/?view=lab)를 열고, 테스트넷 BNB를 조금(0.01 tBNB면 충분) 넣은 뒤 **내 금고 만들기**를 누르세요. 팩토리 [`0x396086f7…CE26`](https://testnet.bscscan.com/address/0x396086f7715ef0C4501803FF24D4D5afE0FdCE26)([Sourcify 소스](https://repo.sourcify.dev/97/0x396086f7715ef0C4501803FF24D4D5afE0FdCE26))에 트랜잭션 한 번을 보내면 내가 소유한 `BannsVault`가 배포되고, 모의 USDT 1,000개가 들어가고, 새 AI 키에 가스비 0.002 tBNB가 전달됩니다. 그 뒤로 방어 테스트는 공격을 그 AI 키로 내 금고에 보내고, 공격자가 바꿔치기·재사용하려는 승인은 내 지갑에 서명을 요청하며, 도장마다 내 트랜잭션으로 연결됩니다. 다섯 번째 공격은 실제 매매입니다. AI 키가 모의 거래소에 300 롱을 열고, 246으로 돌아오고, 같은 키가 20배 롱을 다시 시도합니다. 멈춤 규칙이 없으면 금고가 통과시킵니다(테스트가 바로 닫습니다). 앱에서 멈춤 규칙을 걸면 내 지갑이 `setRules`를 한 번 보내고, 그 뒤로 같은 주문은 `CooldownActive`로 거부됩니다.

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

커널과 컨트랙트 테스트:

```bash
npm test
```

배포용 빌드:

```bash
npm run build
```

`apps/web`은 커널을 직접 돌리는 이전 데모입니다. 서명 승인, 공격 8종 레드팀, 감사 체인을 볼 수 있습니다. `npm run dev`로 실행합니다.

## EASY Residency S6와 맞는 이유

S6의 주제는 *Built for Real Impact, Built for Trust*입니다.

- **보안·프라이버시·신뢰.** 모델이 잘 행동하는지에 기대지 않습니다. 규칙은 소유자 기기만 바꿀 수 있는 컨트랙트에 있고, 승인은 하이브리드 양자내성 서명을 씁니다.
- **실용 AI.** 트레이더가 매일 여는 비서(포지션, 일지, 브리핑)이면서, 실제 권한을 줘도 안전합니다.
- **프로그래머블 머니·마켓.** 지출 규칙과 매매 규칙을 말로 정하는 BNB 체인 위 금고.

## 저장소 구조

```
apps/assistant/       트레이더 앱 (React, 폰 화면, 한국어·영어, 예시 데이터)
packages/contracts/   BannsVault.sol, Hardhat 테스트, BNB 스마트체인·opBNB 테스트넷 배포 스크립트
packages/core/        에이전트 커널 (TypeScript, 프레임워크 없음)
apps/web/             이전 커널 데모와 API 프록시
docs/                 아키텍처, 위협 모델, 지원서 메모
```

## 로드맵

1. 앱에서 정한 매매 규칙 전부를 내 지갑으로 서명하기 (내 테스트넷 금고, 승인 서명, 손실 뒤 멈춤은 완료).
2. 주문 관문 뒤에 거래소 연결: PancakeSwap, 그다음 온체인 선물 거래소.
3. 실제 포지션과 내역을 읽는 읽기 전용 거래소 키.
4. 패스키(WebAuthn) 서명으로 승인 키를 폰 보안 영역에 보관.
5. 메인넷 자금을 넣기 전에 금고 외부 감사.

## 라이선스

MIT
