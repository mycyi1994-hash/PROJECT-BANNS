# EASY Residency S6: application notes / 지원서 메모

> **As submitted, and what changed since / 제출본과 그 뒤 바뀐 것**
>
> The answers below are kept as submitted. Facts that have moved since:
>
> | | In the submitted text | Now |
> |---|---|---|
> | Vault on BNB testnet | `0x6b2D7c1F…f360` (24 refused transactions) | Still there and still true. The current vault is the third deployment, [`0x6076a5B0…d592`](https://testnet.bscscan.com/address/0x6076a5B0Ed7C4415d2DF16C57a36eC010Eb5d592), after the fixes in [VAULT.md](VAULT.md) |
> | Contract tests | 44 Hardhat, 19 fuzz | 60 Hardhat, 20 fuzz |
> | Language model in the app | None | Server chat, call question classifier, morning brief |
> | Exchange connection | None | Binance read-only (refuses keys with trading, transfer or withdrawal rights, and by default keys without an IP restriction). Not yet tried on a real account |
> | Product focus | Rule vault for an AI assistant | Voice teammate: talks a trade through, keeps watch at night and calls. Read-only, cannot trade |
>
> **How the two fit, in one breath (for an interview).** Banns is a voice teammate for traders. The thing people use is the conversation: before a trade it asks why now, where you would be wrong and how much you can lose; at night it watches your position and calls you. That part only reads. The vault is the line we drew before letting any assistant move money: if Banns ever places an order or sends funds, it does so through a contract on BNB Chain whose rules the AI cannot change. Today that path exists only on testnet, and the night watch does not use it.
>
> **두 이야기를 한 번에 (인터뷰용).** Banns는 트레이더의 음성 팀원입니다. 쓰는 건 대화입니다. 매매 전에 왜 지금인지, 어디서 틀렸다고 볼지, 얼마까지 잃어도 되는지 묻고, 밤에는 포지션을 보다가 전화합니다. 이 부분은 읽기만 합니다. 금고는 비서에게 돈을 맡기기 전에 그어 둔 선입니다. Banns가 언젠가 주문을 넣거나 돈을 보낸다면, AI가 바꿀 수 없는 규칙을 가진 BNB 체인 컨트랙트를 거쳐야만 합니다. 지금 그 경로는 테스트넷에만 있고 야간 감시는 쓰지 않습니다.

Draft answers for the company and product part of the application. English is the version to paste; Korean underneath explains it. Founder details belong in the founder profile, not here. Map these to the form's actual fields and edit freely.

지원서의 회사·제품 항목용 초안입니다. 영어가 붙여넣을 버전이고, 아래 한국어는 설명입니다. 창업자 개인 정보는 이 파일이 아니라 창업자 프로필에 쓰세요. 실제 양식 항목에 맞춰 옮기고 자유롭게 고치세요.

S6 facts used here: starts February 2027, 10 weeks (5 online, 5 in Hong Kong), up to $500K per team ($150K SAFE-T for 5% plus $350K uncapped SAFE-T), applications close Dec 28 at 23:59 GMT-8, theme "Built for Real Impact, Built for Trust", focus areas Security, Privacy & Trust (including post-quantum migration and crypto agility); Practical AI; Programmable Money & Markets; AI in Bio & Health. Sources: [YZi Labs](https://www.yzilabs.com/easy-residency), [KuCoin news](https://www.kucoin.com/news/flash/yzi-labs-announces-easy-residency-6-to-launch-in-feb-2027-with-500k-max-investment-per-project), [ChainCatcher](https://www.chaincatcher.com/en/article/2311232).

## Before you submit / 제출 전에 채울 것

Two of these three are still empty, and they are what a reviewer checks first. Fill them in, or say plainly that they are empty.

세 가지 중 두 가지가 아직 비어 있습니다. 심사관이 가장 먼저 확인하는 항목이니, 채우거나 비어 있다고 그대로 쓰세요.

| | Now / 지금 | Put here / 여기에 넣을 것 |
|---|---|---|
| On-chain proof / 온체인 증거 | **Done / 완료**: [`0x6b2D7c1FF4f86d3f1a615288F866CdFEc69df360`](https://testnet.bscscan.com/address/0x6b2D7c1FF4f86d3f1a615288F866CdFEc69df360) on BNB testnet, 24 refused transactions, 3 refusals recorded as events, one round trip through PancakeSwap priced by the vault, and a vault owned by a browser passkey / BNB 테스트넷, 거부된 트랜잭션 24건, 이벤트로 기록된 거부 3건, 금고가 가격을 매긴 PancakeSwap 왕복 매매 1건, 브라우저 패스키가 소유한 금고 | Link the README section "On-chain proof" / README의 "온체인 증거" 링크 |
| Users / 사용자 | 0 | Number of traders who tried it, two or three quotes / 써 본 트레이더 수, 인용 2~3개 |
| Team / 팀 | Not in this file / 이 파일에 없음 | Why you: trading and security background / 왜 이 팀인가: 매매·보안 경력 |

---

## One-liner

**EN.** Banns is a personal AI assistant for traders whose rules are kept by an on-chain vault: you say a rule in plain words and sign it once, and after that the vault refuses anything outside it, even if the AI is hijacked.

**KO.** Banns는 트레이더용 개인 AI 비서입니다. 규칙을 말로 정하고 한 번 서명하면 체인 위 금고가 그 규칙을 지킵니다. AI가 탈취돼도 금고는 규칙 밖의 일을 거부합니다.

## What are you building?

**EN.** Traders are handing AI assistants their exchange keys and wallets. Two things go wrong. The AI gets fooled: one poisoned email or post can steer a model into sending funds to an attacker, and "the model will ask first" is a line in a prompt. And the trader breaks their own rules: two minutes after a loss they re-enter at 20x, because the rule only lived in their head.

Banns treats both as the same problem: a rule that nothing enforces. In the app you say a rule ("block orders for 30 minutes after a loss", "leverage up to 5x", "never send to an address I haven't approved"), sign it once on your phone, and it is stored in BannsVault on BNB Chain. The AI only proposes. A kernel tracks where every value came from and refuses a payee that appeared only in an untrusted message. Whatever gets past that still has to pass the vault, which only the owner's device can change.

The app also does the daily work that makes a trader open it: positions, a trade journal with a weekly report, a liquidation what-if, a briefing, and an attack lab where you watch five attacks fail against your own vault.

What exists today, stated plainly: the vault contract is deployed on BNB Smart Chain testnet (0x6b2D7c1FF4f86d3f1a615288F866CdFEc69df360), and 24 calls that break a rule were sent to it as real transactions and refused; the README links each one. With a browser wallet on testnet, a visitor makes their own vault from the app: the rules they set in the app are written into it, the attack lab sends all five attacks to it as real transactions, and the activity log reads its events. Market prices are live from Binance's public data. Balances, positions, history and the assistant's replies are still sample data: no exchange is connected and there is no language model in the app yet. The contract (44 tests) enforces payee allowlists, per-transaction and daily limits, signed single-use approvals, an owner-only freeze, and the trading rules: orders only in allowlisted markets and as typed fields, a pause after a loss the vault measures itself, leverage and margin caps, quiet hours, a daily loss limit, a cap on how far a spot fill may be from an oracle price, which the vault prices itself from its own balance, and a 24-hour wait before any rule can be loosened or any spending limit raised. The owner can add a withdrawal delay that the owner key alone cannot get round, the agent's refused calls are recorded as events, and the owner can be a passkey instead of a seed phrase. One real venue sits behind the order gate, the PancakeSwap v2 router on testnet, trading mock tokens; there is no perpetuals venue yet. The kernel has 38 tests, and a differential test replays 90 steps of the contract against its TypeScript model.

**KO.** 트레이더가 AI 비서에게 거래소 키와 지갑을 맡기고 있습니다. 여기서 두 가지가 무너집니다. AI가 속습니다. 오염된 메일이나 게시글 하나로 모델이 공격자에게 돈을 보낼 수 있고, "모델이 먼저 묻는다"는 프롬프트 속 한 줄입니다. 그리고 트레이더가 자기 규칙을 깹니다. 손실 2분 뒤 20배로 다시 들어갑니다. 규칙이 머릿속에만 있었기 때문입니다.

Banns는 둘을 같은 문제로 봅니다. 아무도 강제하지 않는 규칙입니다. 앱에서 규칙을 말하고("손실 나면 30분 주문 막아줘", "레버리지 5배까지", "허용 안 한 주소로는 보내지 마"), 폰에서 한 번 서명하면 BNB 체인의 BannsVault에 저장됩니다. AI는 제안만 합니다. 커널이 모든 값의 출처를 추적해 믿을 수 없는 메시지에서만 나온 받는 주소를 거부합니다. 그걸 통과해도 금고를 다시 통과해야 하고, 금고는 소유자 기기만 바꿀 수 있습니다.

트레이더가 매일 열 이유도 앱에 있습니다. 포지션, 매매 일지와 주간 리포트, 청산 시뮬레이션, 브리핑, 내 금고에 공격 다섯 가지가 막히는 것을 보는 방어 테스트.

지금 있는 것을 그대로 쓰면: 금고 컨트랙트는 BNB 스마트체인 테스트넷(0x6b2D7c1FF4f86d3f1a615288F866CdFEc69df360)에 배포돼 있고, 규칙을 어기는 호출 24건을 실제 트랜잭션으로 보내 전부 거부됐습니다. README에 건별 링크가 있습니다. 테스트넷 브라우저 지갑이 있으면 앱에서 내 금고를 만들 수 있고, 앱에서 정한 규칙이 그 금고에 기록되며, 방어 테스트가 공격 5개를 전부 실제 트랜잭션으로 보내고, 활동 기록이 금고 이벤트를 읽습니다. 시세는 바이낸스 공개 데이터로 실시간입니다. 잔고, 포지션, 내역, 비서의 답은 아직 예시 데이터입니다. 거래소가 연결되지 않았고 앱에 언어 모델이 아직 없습니다. 컨트랙트(테스트 44개)는 허용 주소, 건당·하루 한도, 1회용 서명 승인, 소유자 전용 동결, 그리고 매매 규칙을 강제합니다. 허용한 종목과 정해진 항목으로만 받는 주문, 금고가 직접 계산한 손실 뒤의 멈춤, 레버리지·증거금 상한, 주문 금지 시간, 하루 손실 한도, 금고가 자기 잔고로 직접 매기는 현물 체결 가격 상한, 규칙을 느슨하게 바꾸거나 지출 한도를 올릴 때의 24시간 대기입니다. 소유자 키 하나로는 뚫을 수 없는 출금 대기를 걸 수 있고, AI의 거부된 호출은 이벤트로 남고, 소유자는 시드 문구 대신 패스키일 수 있습니다. 주문 관문 뒤에 실제 거래소 한 곳(테스트넷 PancakeSwap v2 라우터, 모의 토큰)이 붙어 있고 선물 거래소는 아직 없습니다. 커널은 테스트 38개가 있고, 차등 테스트가 컨트랙트 90단계를 TypeScript 모델과 대조합니다.

## Why now?

**EN.** Agents now hold money, and the failures are public.

- An AI agent guarding a prize pool was talked into paying it out, about $47,000, on the 482nd attempt ([The Block, Nov 2024](https://www.theblock.co/post/328747)).
- A prompt injection delivered with a free NFT reportedly got an agent-controlled wallet to send out about $174,000 ([Cointelegraph, May 2026](https://cointelegraph.com/news/grok-bankr-wallet-free-nft-prompt-injection)).
- No attacker is needed: an agent lost about $440,000 through a chain of its own errors ([KuCoin news, Feb 2026](https://www.kucoin.com/news/flash/ai-agent-lobstar-wilde-loses-440-000-in-solana-transfer-error)).
- Before AI, the same shape: 3Commas confirmed a leak of users' exchange API keys in December 2022, and one analysis put verified user losses at about $27M across 86 users ([Cointelegraph](https://cointelegraph.com/news/3commas-ceo-confirms-api-key-leak-following-warning-from-cz), [HAPI analysis](https://forklog.com/en/api-key-leaks-and-exchange-inaction-a-hapi-analysis-of-the-3commas-incident/)).

In every case the limit on what the agent could do was in software the attacker could reach. The fix is not a smarter model. It is a limit the model cannot change.

**KO.** 에이전트가 돈을 쥐기 시작했고, 사고가 공개적으로 나고 있습니다. 상금을 지키던 AI 에이전트가 482번째 시도에서 설득당해 약 4만 7천 달러를 내줬습니다. 무료 NFT에 실린 프롬프트 인젝션으로 에이전트가 관리하던 지갑에서 약 17만 4천 달러가 빠져나간 것으로 보도됐습니다. 공격자가 없어도 사고가 납니다. 에이전트 하나는 자기 오류가 이어져 약 44만 달러를 잃었습니다. AI 이전에도 같은 구조였습니다. 3Commas는 2022년 12월 사용자 거래소 API 키 유출을 인정했고, 한 분석은 확인된 사용자 피해를 86명, 약 2,700만 달러로 집계했습니다.

모든 사례에서 에이전트가 할 수 있는 일의 한계가 공격자가 닿을 수 있는 소프트웨어 안에 있었습니다. 해법은 더 똑똑한 모델이 아니라, 모델이 바꿀 수 없는 한계입니다.

## Which S6 focus areas?

**EN.** Security, Privacy & Trust (primary): limits enforced by a contract instead of a prompt, an owner that can be a passkey on the phone, provenance-based injection defense, and in the kernel hybrid post-quantum approval signatures (Ed25519 + ML-DSA-65) with a crypto-agile verify policy (on chain the vault checks ECDSA or ERC-1271; post-quantum verification on chain is future work). Practical AI: a daily assistant for traders. Programmable Money & Markets: spending and trading rules as on-chain policy on BNB Chain.

**KO.** 보안·프라이버시·신뢰(주력): 프롬프트가 아니라 컨트랙트가 강제하는 한도, 폰의 패스키가 될 수 있는 소유자, 출처 기반 인젝션 방어, 그리고 커널 안의 암호 민첩성을 갖춘 하이브리드 양자내성 승인 서명(체인 위 금고는 ECDSA나 ERC-1271로 검사하고, 체인 위 양자내성 검증은 이후 과제). 실용 AI: 트레이더가 매일 쓰는 비서. 프로그래머블 머니·마켓: 지출·매매 규칙을 BNB 체인의 온체인 정책으로.

## How is this different?

**EN.**

| | Where the limit lives | If the bot or AI is compromised |
|---|---|---|
| Trading bots on exchange API keys | The bot's server | Attacker trades with every key the server holds |
| Telegram and custodial bots | The bot's own wallet | Attacker holds the funds |
| AI agents with a wallet | The prompt | Attacker tells the model what to do |
| **Banns** | A contract only your device can change | Attacker is held to your allowlist and daily limit |

Banns also applies the limit to the owner. A rule you set calmly still holds when you are not calm, and loosening it takes 24 hours.

**KO.** 거래소 API 키로 도는 매매 봇은 한계가 봇 서버에 있어서, 서버가 뚫리면 공격자가 모든 키로 매매합니다. 텔레그램·수탁형 봇은 봇의 지갑에 자금이 있어서 공격자가 자금을 쥡니다. 지갑을 가진 AI 에이전트는 한계가 프롬프트에 있어서 공격자가 모델에게 시키면 됩니다. Banns는 한계가 내 기기만 바꿀 수 있는 컨트랙트에 있어서, 뚫려도 공격자는 내 허용 주소와 하루 한도 안에 갇힙니다.

그리고 Banns는 이 한계를 소유자 본인에게도 적용합니다. 차분할 때 건 규칙은 차분하지 않을 때도 유지되고, 느슨하게 바꾸려면 24시간이 걸립니다.

## How far along are you?

**EN.** Working prototype, no users yet. Live app: https://mycyi1994-hash.github.io/PROJECT-BANNS/ (live prices; sample portfolio). Open source: github.com/mycyi1994-hash/PROJECT-BANNS. Vault contract with 44 tests (spending limits, signed approvals, trading rules with a 24-hour loosening delay, spot fills priced by the vault itself, a PancakeSwap spot adapter, an optional withdrawal delay, refusals recorded as events), a passkey owner contract tested with a real browser passkey, kernel with 38 tests, a 90-step differential test between the contract and its model, 19 property tests (fuzzing) that notice each of 42 checks when it is removed from the contracts, Korean and English app. On BNB Smart Chain testnet at 0x6b2D7c1FF4f86d3f1a615288F866CdFEc69df360, source verified on Sourcify. With a browser wallet, the app makes your own testnet vault, writes your rules into it and attacks it with real transactions. Not yet done: a language model in the app (it needs a server for the API key), real tokens and a perpetuals venue behind the order gate, a real exchange connection, tests on real phones and wallet apps.

**KO.** 동작하는 프로토타입, 아직 사용자 없음. 앱은 위 주소에서 열립니다(시세는 실시간, 포트폴리오는 예시). 저장소 공개. 금고 컨트랙트 테스트 44개(지출 한도, 서명 승인, 매매 규칙과 24시간 완화 대기, 금고가 직접 매기는 현물 체결 가격, PancakeSwap 현물 어댑터, 선택형 출금 대기, 이벤트로 남는 거부), 실제 브라우저 패스키로 검증한 패스키 소유자 컨트랙트, 커널 테스트 38개, 컨트랙트와 모델 사이의 90단계 차등 테스트, 컨트랙트에서 검사 42개를 하나씩 지워도 전부 잡아내는 속성 테스트(퍼징) 19개, 한국어·영어 앱. BNB 스마트체인 테스트넷 0x6b2D7c1FF4f86d3f1a615288F866CdFEc69df360에 배포, Sourcify에서 소스 검증. 브라우저 지갑이 있으면 앱이 내 테스트넷 금고를 만들고, 내 규칙을 그 금고에 기록하고, 실제 트랜잭션으로 공격해 볼 수 있습니다. 아직 안 된 것: 앱의 언어 모델(API 키를 둘 서버 필요), 주문 관문 뒤의 실제 토큰과 선물 거래소, 실제 거래소 연결, 실제 폰·지갑 앱 테스트.

## Business model (hypotheses)

**EN.**
1. Subscription for the assistant: journal, reports, briefing, alerts. Rules and the vault stay free, because safety should not be the paid tier.
2. A small fee on swaps and orders routed through the vault.
3. The rule vault as a component for other trading bots, wallets and agent apps that need limits their own servers cannot lift (B2B, per active vault).

**KO.** ① 비서 구독(일지, 리포트, 브리핑, 알림). 규칙과 금고는 무료로 둡니다. 안전이 유료 등급이어서는 안 됩니다. ② 금고를 거치는 스왑·주문에 소액 수수료. ③ 자기 서버로는 풀 수 없는 한도가 필요한 다른 매매 봇·지갑·에이전트 앱에 규칙 금고를 부품으로 제공(B2B, 활성 금고당 과금). 모두 검증할 가설입니다.

## What would you do in the 10 weeks?

**EN.**
- Weeks 1–5 (online): the assistant on Claude through a small server that runs the kernel, so every proposed action goes through its checks; passkey as the default owner in the app and the agent key off the browser; PancakeSwap spot with real tokens in the app (the adapter already runs on testnet); a read-only exchange connection; closed beta with 50 traders.
- Weeks 6–10 (Hong Kong): one on-chain perpetuals venue on BNB Chain behind the order gate; the rules as a module for existing smart accounts; external review of the vault; demo day with beta numbers: rules set per user, orders the vault refused, attacks blocked, weekly active traders.

**KO.** 1–5주(온라인): 커널을 돌리는 작은 서버를 거쳐 Claude 위에서 동작하는 비서(모든 제안 동작이 커널 검사를 거침), 앱의 기본 소유자를 패스키로 하고 AI 키를 브라우저 밖으로, 앱에서 실제 토큰으로 PancakeSwap 현물(어댑터는 이미 테스트넷에서 동작), 읽기 전용 거래소 연결, 트레이더 50명 클로즈드 베타. 6–10주(홍콩): 주문 관문 뒤에 BNB 체인 온체인 선물 거래소 한 곳, 기존 스마트 계정용 모듈로서의 규칙, 금고 외부 검토, 베타 지표(사용자당 규칙 수, 금고가 거부한 주문, 차단한 공격, 주간 활성 트레이더)로 데모데이.

## Biggest risks

**EN.**
- **Centralized exchanges.** The chain cannot stop an order placed on a CEX. There we rely on trade-only keys with withdrawals off; the full guarantee covers the vault and on-chain venues. Most volume is still on CEXs, so this is the largest product risk.
- **Rules that annoy.** A rule that blocks a good trade gets removed. Mitigation: the 24-hour removal wait, and the journal showing what each rule saved.
- **Smart-contract risk.** The vault holds funds. Audit before mainnet; low limits first.
- **No traction yet.** The first milestone is 50 traders using it weekly, before anything else.

**KO.** 중앙화 거래소: CEX 주문은 체인이 막을 수 없습니다. 거기서는 출금 권한을 끈 거래 전용 키에 기대고, 완전한 보장은 금고와 온체인 거래소에 적용됩니다. 거래량 대부분이 아직 CEX에 있으므로 가장 큰 제품 위험입니다. 귀찮은 규칙: 좋은 매매를 막은 규칙은 지워집니다. 24시간 해제 대기와, 규칙이 지켜 준 금액을 보여주는 일지로 완화합니다. 컨트랙트 위험: 금고가 자금을 보관하므로 메인넷 전 감사, 처음엔 낮은 한도. 견인력 없음: 다른 무엇보다 먼저 트레이더 50명의 주간 사용이 첫 목표입니다.

---

## "Building with AI" section

**EN.** Link the repository. It was built with Claude Code. The kernel's planner runs Claude through a manual Messages API tool loop, so every tool call passes the kernel's approval gate before it runs. The skill in [`skills/banns-tool-author`](../skills/banns-tool-author/SKILL.md) is the procedure we give our coding agent for adding a tool without weakening the kernel.

**KO.** 이 저장소 링크를 넣으세요. Claude Code로 만들었습니다. 커널의 플래너는 Messages API 수동 도구 루프로 Claude를 돌려서, 모든 도구 호출이 실행 전에 커널 승인 게이트를 지납니다. [`skills/banns-tool-author`](../skills/banns-tool-author/SKILL.md)는 커널 안전성을 해치지 않고 새 도구를 추가하는 절차를 코딩 에이전트에게 주는 스킬입니다.
