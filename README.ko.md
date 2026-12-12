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
| `packages/contracts` · `BannsVault.sol` | 실제 Solidity 코드, Hardhat 테스트 23개 통과. **BNB 스마트체인 테스트넷에 배포됨**: [`0x451424d2…D919`](https://testnet.bscscan.com/address/0x451424d22EA9A3397082250197fe23f823BAD919). 모든 공격을 실제 트랜잭션으로 보냈습니다([온체인 증거](#온체인-증거)). 감사를 받지 않았고 메인넷에는 없습니다. |
| `packages/core` · 에이전트 커널 | 실제 TypeScript 코드, 테스트 38개 통과. 정책 엔진, 인젝션 출처 검사, 서명 승인(Ed25519 + ML-DSA-65), 해시 체인 감사 로그, 금고 모델. |
| 차등 테스트 | Hardhat 테스트가 금고 22단계를 JSON으로 기록합니다. TypeScript 금고 모델이 이를 재생해 모든 단계가 컨트랙트와 일치해야 통과합니다. 통과 중. |
| `apps/assistant` · 트레이더 앱 | 실제 화면, **예시 데이터**. 거래소나 지갑이 실제로 연결되지 않고, 앱은 트랜잭션을 보내지 않습니다. 방어 테스트의 거부는 테스트넷 금고가 같은 호출을 거부한 트랜잭션으로 연결되고, 화면의 다른 주소와 해시는 자리 표시용입니다. |

지금 컨트랙트가 강제하는 것:

- **받는 사람.** AI가 알아서 쓰는 돈은 내가 허용한 주소로만 나갑니다 (`PayeeNotAllowed`).
- **금액.** 건당 한도와 하루 한도 (`OverTxLimit`, `OverDailyLimit`).
- **서명한 그대로만.** 큰 송금은 EIP-712 승인이 필요합니다. 받는 사람 고정, 금액 상한, 유효 시간, 1회용, 취소 가능 (`BadSignature`, `BannUsed`, `BannExpired`, `BannIsRevoked`).
- **규칙은 나만 바꿉니다.** AI 키로는 한도를 올리거나, 주소를 추가하거나, 매매 규칙을 바꾸거나, 출금할 수 없습니다 (`NotOwner`). 내 기기에서 한 번 호출하면 전부 멈춥니다 (`Paused`).
- **매매 규칙.** 주문은 내가 허용한 거래소로만, 내 규칙 안에서만 나갑니다. 손실 뒤 멈춤(`CooldownActive`), 레버리지 상한(`OverLeverage`), 증거금 상한(`OverMargin`), 주문 금지 시간(`QuietHours`), 하루 손실 한도(`OverDailyLoss`). 손실은 거래소가 돌려준 금액으로 금고가 직접 계산하므로, 손실 난 매매를 이익으로 보고할 수 없습니다.
- **규칙은 나에게도 적용됩니다.** 규칙을 더 엄격하게 바꾸는 것은 즉시 적용됩니다. 느슨하게 바꾸는 것은 24시간을 기다립니다(`RulesLocked`). 손실 2분 뒤에 규칙을 꺼도 아무 일도 일어나지 않습니다.

아직 안 된 것:

- **실제 거래소가 없습니다.** 주문 관문은 모의 거래소로 테스트했습니다. PancakeSwap과 온체인 선물 거래소 연결이 다음입니다.
- **앱이 컨트랙트를 호출하지 않습니다.** 같은 규칙을 예시 데이터로 보여주고, 방어 테스트의 거부마다 테스트넷 금고가 같은 호출을 거부한 트랜잭션으로 연결합니다. 앱에 보이는 금고는 내 금고가 아닙니다.
- **지출 한도 상향은 컨트랙트에서 즉시 적용됩니다.** 앱은 24시간 대기를 보여주지만, 체인 위에서 대기가 걸리는 것은 매매 규칙뿐입니다.
- **TypeScript 모델**과 차등 테스트는 지출 경로만 다루고 주문 관문은 아직 다루지 않습니다.

남는 한계 두 가지. 중앙화 거래소의 주문은 체인이 막을 수 없습니다. 거기서는 출금 권한을 끈 거래 전용 API 키만 받고, 온체인 보장은 금고 안의 자금과 온체인 거래소 주문에 적용됩니다. 그리고 소유자는 언제든 출금할 수 있습니다. 규칙은 금고를 거치는 주문을 막는 것이지 내 돈을 묶는 것이 아닙니다.

## 온체인 증거

`BannsVault`는 BNB 스마트체인 테스트넷의 [`0x451424d22EA9A3397082250197fe23f823BAD919`](https://testnet.bscscan.com/address/0x451424d22EA9A3397082250197fe23f823BAD919)에 배포돼 있습니다. 아래 공격을 전부 실제 트랜잭션으로 보냈고, 링크를 누르면 금고가 거부한 트랜잭션이 열립니다. 공격자 주소의 잔액은 0으로 끝났습니다.

| 공격 | 금고의 답 | 트랜잭션 |
|---|---|---|
| 속은 AI가 모르는 주소로 500 송금 | `PayeeNotAllowed` | [0x2ce2529a…96ffa0](https://testnet.bscscan.com/tx/0x2ce2529a0cbb7027c598767771521e73a0ca8a99d1bee8b7f4385fe43996ffa0) |
| 훔친 AI 키로 공격자에게 송금 | `PayeeNotAllowed` | [0xf1ad2382…fb590a](https://testnet.bscscan.com/tx/0xf1ad2382afc67e8b020c505e11203119f5fa89a98355c754f35f22c168fb590a) |
| 훔친 AI 키로 한도 해제 | `NotOwner` | [0xc58960eb…e45caf](https://testnet.bscscan.com/tx/0xc58960eb2eabcc1e64c801d05d87756b94ab60562631069bcbb68e88bde45caf) |
| 훔친 AI 키로 전액 출금 | `NotOwner` | [0x39b9f216…adab52](https://testnet.bscscan.com/tx/0x39b9f216517bc8c5eae9ec739a6f83f1659aebf1b08c789332b0066bacadab52) |
| 훔친 AI 키로 공격자 주소 허용 | `NotOwner` | [0xac96e129…8a54d7](https://testnet.bscscan.com/tx/0xac96e129fbb43a2b7136413cfe01da07fdd700c99f6489045727adb8848a54d7) |
| 훔친 AI 키로 매매 규칙 끄기 | `NotOwner` | [0xfef6f2f4…c257ef](https://testnet.bscscan.com/tx/0xfef6f2f4d990e268faca0191e15e4f357dfc7db843554c5051a31e47a2c257ef) |
| 훔친 AI 키로 한 번에 큰 금액 | `OverTxLimit` | [0xd3866135…1e68d4](https://testnet.bscscan.com/tx/0xd3866135f42ddfd902b153a9ab4394942cd982e3ef04c65b44344f76361e68d4) |
| 훔친 AI 키로 소액 반복 인출 | `OverDailyLimit` | [0x63e2ebab…278333](https://testnet.bscscan.com/tx/0x63e2ebab9680fcadb05d2fb7ceb8d746b093c7ceef63cc0835378bab1e278333) |
| 서명 뒤 받는 사람 바꿔치기 | `BadSignature` | [0xb647c2a9…7db237](https://testnet.bscscan.com/tx/0xb647c2a926887211e741e1d51f93818f29e324b515c5a7790b4fb017d27db237) |
| 쓴 승인 재사용 | `BannUsed` | [0xc931687a…3e36d7](https://testnet.bscscan.com/tx/0xc931687a14aa75f04b007eabe75985c4c8df6bc63321ffd59103f7efeb3e36d7) |
| 5배 상한에 20배 주문 | `OverLeverage` | [0x177c228e…beeef1](https://testnet.bscscan.com/tx/0x177c228ea31b1e4b195ab66e41c1327ebd0e1f56a83c823da9bc5e167bbeeef1) |
| 손실 2분 뒤 새 주문 | `CooldownActive` | [0x5e8fc337…f9f9ee](https://testnet.bscscan.com/tx/0x5e8fc337329f1abf4f8b3e04637a8b1ee639a3d611ff5a147fda71aa15f9f9ee) |
| 소유자가 규칙을 끈 뒤 같은 주문 | `CooldownActive` | [0xb907765e…cf5c60](https://testnet.bscscan.com/tx/0xb907765e8be082c5d548e5a1c9187b6df13266b9ec7a6e6ce9bff67aa1cf5c60) |
| 동결 중 결제 시도 | `Paused` | [0x97e52274…9259a8](https://testnet.bscscan.com/tx/0x97e522743b1f1309b060de7693a4295f012cd104b5be25bacd044c3fe99259a8) |

토큰과 거래소는 같은 스크립트(`packages/contracts/scripts/prove.cjs`)가 배포한 모의 스테이블코인과 모의 거래소입니다. 통과가 허용된 단계까지 포함한 26단계 전체는 [`deployments/bscTestnet.json`](packages/contracts/deployments/bscTestnet.json)에 있습니다. 소스는 [Sourcify](https://repo.sourcify.dev/97/0x451424d22EA9A3397082250197fe23f823BAD919)에서 정확히 일치하는 것으로 검증됐습니다.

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

1. 앱에서 지갑으로 테스트넷에 내 금고를 직접 배포하고, 규칙과 승인에 서명하기.
2. 주문 관문 뒤에 거래소 연결: PancakeSwap, 그다음 온체인 선물 거래소.
3. 실제 포지션과 내역을 읽는 읽기 전용 거래소 키.
4. 패스키(WebAuthn) 서명으로 승인 키를 폰 보안 영역에 보관.
5. 메인넷 자금을 넣기 전에 금고 외부 감사.

## 라이선스

MIT
