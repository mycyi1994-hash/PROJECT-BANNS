# EASY Residency S6: application notes / 지원서 메모

Draft answers for the company and product part of the application. English is the version to paste; Korean underneath explains it. Founder details belong in the founder profile, not here. Map these to the form's actual fields and edit freely.

지원서의 회사·제품 항목용 초안입니다. 영어가 붙여넣을 버전이고, 아래 한국어는 설명입니다. 창업자 개인 정보는 이 파일이 아니라 창업자 프로필에 쓰세요. 실제 양식 항목에 맞춰 옮기고 자유롭게 고치세요.

S6 facts used here: starts February 2027, 10 weeks (5 online, 5 in Hong Kong), up to $500K per team ($150K SAFE-T for 5% plus $350K uncapped SAFE-T), applications close Dec 28 at 23:59 GMT-8, theme "Built for Real Impact, Built for Trust", focus areas Security, Privacy & Trust (including post-quantum migration and crypto agility); Practical AI; Programmable Money & Markets; AI in Bio & Health. Sources: [YZi Labs](https://www.yzilabs.com/easy-residency), [KuCoin news](https://www.kucoin.com/news/flash/yzi-labs-announces-easy-residency-6-to-launch-in-feb-2027-with-500k-max-investment-per-project), [ChainCatcher](https://www.chaincatcher.com/en/article/2311232).

---

## One-liner

**EN.** Banns is a personal AI agent that asks before it acts: every irreversible action is a signed, post-quantum notice of intent you approve on your phone, and payments run from an on-chain vault that enforces exactly what you signed.

**KO.** Banns는 행동하기 전에 먼저 묻는 개인 AI 에이전트입니다. 되돌릴 수 없는 모든 행동은 폰에서 승인하는 양자내성 서명 의도 공고가 되고, 결제는 서명한 범위만 허용하는 온체인 볼트에서 나갑니다.

## What are you building?

**EN.** Personal agents that book, pay and message for you are taking off; in Korea, Pickle reported about 400,000 monthly users within weeks of launch. They all share one weak point: the moment the agent does something you can't undo. A model that reads one poisoned email or web page can be steered into paying the wrong wallet, and "the model will ask first" lives in a prompt, not in a security boundary.

Banns moves that boundary into code. The model only proposes tool calls. A kernel tracks where every value came from; a payee that appeared only in untrusted content is refused before the user is even asked. Everything irreversible becomes a *bann*, a canonical description of exactly what will happen, signed on the user's phone with Ed25519 + ML-DSA-65. Payments then go through BannsVault on BNB Chain, which checks the same mandate on-chain: payee, cap, expiry, single use, revocation. Small allowlisted payments run on their own inside on-chain daily limits, so the agent stays useful.

The prototype is open source: the kernel (38 tests), the vault contract (14 Hardhat tests, plus a differential test that replays the contract's behaviour against the TypeScript model), a red-team suite of 8 attacks that all fail, and a Korean/English demo app.

**KO.** 예약·결제·메시지를 대신하는 개인 에이전트가 빠르게 퍼지고 있습니다(한국에서 Pickle은 출시 몇 주 만에 MAU 약 40만을 밝혔습니다). 공통 약점은 되돌릴 수 없는 일을 하는 순간입니다. 오염된 메일·웹페이지 하나로 모델이 엉뚱한 지갑에 돈을 보낼 수 있고, "모델이 먼저 묻는다"는 약속은 프롬프트 안에 있을 뿐 보안 경계가 아닙니다.

Banns는 그 경계를 코드로 옮깁니다. 모델은 도구 호출을 제안만 하고, 커널이 모든 값의 출처를 추적해 비신뢰 콘텐츠에서만 나온 수취인은 사용자에게 묻기도 전에 거부합니다. 되돌릴 수 없는 일은 모두 공고(bann)가 되고, 사용자가 폰에서 Ed25519 + ML-DSA-65로 서명합니다. 결제는 BNB 체인의 BannsVault가 같은 위임을 온체인에서 다시 검증합니다(수취인, 상한, 만료, 1회용, 취소). 허용 가맹점 소액 결제는 온체인 일일 한도 안에서 알아서 처리돼 편의성도 유지됩니다.

프로토타입은 오픈소스입니다: 커널(테스트 38개), 볼트 컨트랙트(Hardhat 테스트 14개 + 컨트랙트와 TS 모델의 차등 테스트), 공격 8종이 모두 실패하는 레드팀, 한국어/영어 데모 앱.

## Why now?

**EN.** Three things landed at once. Consumer agents went mainstream and started touching money and phone calls. Prompt injection moved from papers to production: Pickle's CEO said the service saw more than 500 automated injection attempts in five days ([Edaily](https://en.edaily.co.kr/news/eda202611255107/)). And NIST's post-quantum signatures (FIPS 204) are standardized while most wallets and agents still sign with keys a future quantum computer can forge. The approvals people give agents today need to stay valid and unforgeable for years.

**KO.** 세 가지가 동시에 왔습니다. 소비자 에이전트가 대중화되며 돈과 전화를 다루기 시작했고, 프롬프트 인젝션이 논문에서 실서비스 문제가 됐고(Pickle 대표는 5일간 500건 이상의 자동 인젝션 시도를 밝힘), NIST 양자내성 서명(FIPS 204)이 표준이 됐지만 대부분의 지갑·에이전트는 아직 미래 양자컴퓨터로 위조 가능한 키로 서명합니다. 지금 에이전트에게 주는 승인은 수년간 위조 불가능해야 합니다.

## Which S6 focus areas?

**EN.** Security, Privacy & Trust (primary): hybrid post-quantum approvals with a crypto-agile verify policy, provenance-based injection defense, device-key encrypted memory, minimal-disclosure agent-to-agent protocol. Practical AI: a consumer assistant for real errands. Programmable Money & Markets: on-chain spending mandates and stablecoin settlement between agents.

**KO.** 보안·프라이버시·신뢰(주력), 실용 AI, 프로그래머블 머니·마켓. 세 영역이 한 제품 안에서 맞물립니다.

## How is this different from Pickle and other assistants?

**EN.** Pickle proved the demand and the agent-to-agent social loop. Public reviews describe its safeguards as service-side: authorized staff can view conversations and memories to run the service ([Carly's review](https://www.usecarly.com/blog/pickle-ai/)), disclosure settings don't fully limit processing by the service or model providers, and its card payments with BC Card were still being verified ([Edaily](https://en.edaily.co.kr/news/eda202611255107/)). Card access is time-limited with no early off switch ([Datapopcorn](https://datapopcorn.ai/blog/en/pickle-ai-agent-guide)).

Banns makes the guarantees verifiable by the user instead of promised by the operator: the approval key is on the user's phone, the agent key cannot approve anything, spending limits live in a contract, memory is ciphertext to the operator, and friends' agents see free/busy only. The kernel is also usable as a trust layer under other agents.

**KO.** Pickle은 수요와 에이전트 간 소셜 루프를 증명했습니다. 다만 공개 리뷰를 보면 안전장치가 운영사 쪽에 있습니다(권한 있는 직원이 대화·기억 열람 가능, 공개 설정이 처리 범위를 완전히 제한하지 않음, BC카드 결제는 검증 단계, 카드 접근 조기 해제 버튼 없음). Banns는 이를 운영사의 약속이 아니라 사용자가 검증할 수 있는 구조로 바꿉니다: 승인 키는 사용자 폰에, 에이전트 키는 승인 불가, 한도는 컨트랙트에, 기억은 운영사에게 암호문, 친구 에이전트는 빈 시간만. 커널은 다른 에이전트 밑에 까는 신뢰 레이어로도 쓸 수 있습니다.

## How far along are you?

**EN.** Working prototype, no users yet. Open source at github.com/mycyi1994-hash/PROJECT-BANNS: agent kernel with Claude Opus 5.5 planner, BannsVault contract with tests, differential test between contract and model, red-team suite, bilingual demo. Next: testnet deployment on BNB Smart Chain and opBNB, passkey signer, first real connectors, closed beta in Seoul and Hong Kong.

**KO.** 동작하는 프로토타입, 아직 사용자 없음. 위 저장소에 전부 공개. 다음 단계: BNB 스마트체인·opBNB 테스트넷 배포, 패스키 서명, 첫 실제 커넥터, 서울·홍콩 클로즈드 베타.

## Business model (hypotheses)

**EN.**
1. Consumer subscription with usage tiers, the model Pickle and others use outside Korea.
2. A small fee on mandate-lane payments executed through the vault.
3. The Banns kernel and vault as a trust layer for other agent apps and wallets that need human approval, spending limits and audit (B2B, per active user).

**KO.** ① 사용량 기반 소비자 구독 ② 볼트 위임 레인 결제에 소액 수수료 ③ 다른 에이전트 앱·지갑에 승인·한도·감사 기능을 붙이는 신뢰 레이어(B2B, 활성 사용자당 과금). 모두 검증할 가설입니다.

## What would you do in the 10 weeks?

**EN.**
- Weeks 1–5 (online): testnet vault, passkey (ERC-1271) signer, calendar + email + one booking partner behind the kernel, 50-person closed beta in Seoul.
- Weeks 6–10 (Hong Kong): stablecoin on-ramp partner, HK merchants on the autonomous lane allowlist, external review of the vault and kernel, demo day with live beta metrics: banns approved vs. objected, injections blocked, time saved per task.

**KO.** 1–5주(온라인): 테스트넷 볼트, 패스키 서명, 캘린더·메일·예약 파트너 연동, 서울 50명 클로즈드 베타. 6–10주(홍콩): 스테이블코인 온램프 파트너, 홍콩 가맹점 자율 레인 등록, 볼트·커널 외부 검토, 실제 베타 지표(승인/반대 비율, 차단한 인젝션, 작업당 절약 시간)로 데모데이.

## Biggest risks

**EN.** Approval fatigue (mitigated by the autonomous lane and pre-approved bann templates); connector coverage versus incumbents with large teams; regulation of agent-initiated payments (mitigated by keeping custody with the user's vault and starting with stablecoins in Hong Kong's licensing regime); smart-contract risk (audit before mainnet).

**KO.** 승인 피로(자율 레인과 사전 승인 템플릿으로 완화), 큰 팀 대비 커넥터 범위, 에이전트 결제 규제(자산은 사용자 볼트에 두고 홍콩 스테이블코인 제도 안에서 시작), 컨트랙트 위험(메인넷 전 감사).

---

## "Building with AI" section

**EN.** Link the repository. It was built with Claude Code, and the product itself runs on Claude through a manual Messages API tool loop so every call passes the kernel's approval gate. The skill in [`skills/banns-tool-author`](../skills/banns-tool-author/SKILL.md) is the procedure we give our coding agent for adding a tool to Banns without weakening the kernel.

**KO.** 이 저장소 링크를 넣으세요. Claude Code로 만들었고, 제품 자체도 Messages API 수동 도구 루프로 Claude를 돌려 모든 호출이 커널 승인 게이트를 지나게 했습니다. [`skills/banns-tool-author`](../skills/banns-tool-author/SKILL.md)는 커널 안전성을 해치지 않고 새 도구를 추가하는 절차를 코딩 에이전트에게 주는 스킬입니다.
