# Banns · EASY Residency S6

[YZi Labs program](https://www.yzilabs.com/easy-residency) · [Working demo](https://mycyi1994-hash.github.io/PROJECT-BANNS/) · [Technical evidence](BSC.md) · [Previous answers](APPLICATION_SUBMITTED.md)

Draft updated 31 December 2026. The program page lists January 18, 23:59 GMT−8, equivalent to 19 January 2027, 16:59 KST. The earlier answers are preserved as written. This revision has not been submitted.

## One line

Banns gives a solo trader a desk that checks the depth of a BNB market, challenges a decision and brings it back for review.

혼자 매매하는 사람이 BNB 시장의 유동성을 확인하고 자기 판단의 반대 근거를 검토한 뒤 결과까지 복기하는 트레이딩 데스크입니다.

## Customer and problem

A trader sees a price on an exchange and assumes a larger swap will clear near that price. By the time the result is known, the trader has forgotten what would have changed their mind. We are starting with self-directed BNB traders who already write notes and switch between a DEX, an explorer and a journal.

거래소의 한 줄 시세만 보고 주문 수량을 키우면 예상과 실제 체결 조건이 달라집니다. 나중에 결과를 보면 어떤 조건에서 포기하기로 했는지도 기억하기 어렵습니다. DEX와 탐색기, 매매 일지를 따로 쓰는 개인 BNB 트레이더가 첫 고객입니다.

## Product

Start with a WBNB/USDT pool. Compare 1 and 100 WBNB at the same finalized block. Bring the estimate to a team review. The market role explains average price, risk compares price impact, and the on-chain role identifies the source. The trader writes a thesis, a condition that would change it and a review time. The decision returns for an outcome, even if the trader did nothing.

WBNB/USDT 풀의 한 확정 블록에서 1개와 100개를 비교합니다. 시장 담당자는 예상 평균 가격을, 리스크 담당자는 가격 영향을, 온체인 담당자는 근거를 점검합니다. 사용자는 판단과 이를 바꿀 조건, 다시 볼 시점을 남깁니다. 거래를 포기한 결정도 복기할 수 있습니다.

## Why BNB Chain

We need the reserves of the pool the trader actually cares about. An exchange candle cannot reproduce a PancakeSwap V2 swap on BSC. We check the factory and token order against the same block used for reserves, so a review can refer to a specific pool and point in time. On BSC testnet, a separate vault enforces payee permissions outside the language model. Two transaction receipts show a payment that succeeded and one that reverted. The trader can inspect each on BscScan. Aster testnet is a separate practice venue.

PancakeSwap의 체결 조건을 재현하려면 그 자산이 거래되는 BSC 풀의 실제 준비금이 필요합니다. 풀 주소와 토큰 순서, 준비금을 같은 블록에서 확인하므로 복기할 때 어느 시점의 무엇을 봤는지 알 수 있습니다. 별도 BSC 테스트넷 금고에서는 모델 밖의 계약이 지급 권한을 검사합니다. 성공과 실패 영수증을 탐색기에서 확인할 수 있습니다. Aster 모의 주문은 별도 경로입니다.

## Practical AI and trust

Calculations and receipt checks are deterministic. Roles organize evidence and questions for one assistant. On the public demo, chat replies are examples. Open-ended discussion requires a configured server. A member's instructions cannot grant wallet authority. The public desk never signs a transaction. The existing testnet wallet and optional night watch are separate tools.

계산과 영수증 대조는 고정된 절차를 따릅니다. 팀원별 지침과 근거를 하나의 어시스턴트에 전달합니다. 공개판은 대화 예시를 제공하며 자유 대화에는 서버가 필요합니다. 지침을 바꿔도 지갑 권한은 늘어나지 않습니다. 데스크 조회는 서명하지 않습니다. 기존 테스트넷 지갑과 야간 감시 도구는 분리되어 있습니다.

## Why users might return

Each completed review adds a comparison between an earlier belief and an observed outcome. On the next visit, Banns surfaces decisions due for review. We want to learn whether people return to a record of their own decisions and change a rule after seeing a recurring mistake. A paid tier could add recurring reviews, reports and alerts. Basic source checks should remain free.

사용자가 남긴 기준과 실제 관찰 결과가 함께 쌓입니다. 다음 방문에서는 복기할 시점이 된 판단을 먼저 보여 줍니다. 자신의 실수가 반복되는 것을 확인한 뒤 실제로 기준을 바꾸는지 검증하려 합니다. 기본 출처 확인은 무료로 두고 정기 복기와 보고서, 알림에 대한 지불 의사를 확인할 계획입니다.

## Ten-week validation plan

Recruit a small group of self-directed BNB traders with consent. Compare their usual process to the desk on matched scenarios. Measure time to identify unacceptable price impact, decisions with an explicit invalidation condition, seven-day review completion and willingness to pay. Include skipped reviews and RPC failures. No external adoption, paid conversions or investment performance are claimed.

참여에 동의한 개인 트레이더에게 비슷한 두 상황을 주고 기존 절차와 데스크를 비교합니다. 허용 범위를 넘은 가격 영향을 알아채는 시간, 판단을 바꿀 조건을 남긴 비율, 7일 내 복기율과 지불 의사를 측정합니다. 누락과 조회 실패도 집계합니다. 아직 외부 사용자 성과나 수익성 자료는 없습니다.
