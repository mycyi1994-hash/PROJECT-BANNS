# BANNS 화면별 검수

[기존 화면 기록](https://github.com/mycyi1994-hash/PROJECT-BANNS/blob/a549dfda6d567caa00f40c539e19fefd13e106cb/docs/UX-REVIEW.ko.md)과 같은 시연 상황을 사용했습니다. 점수는 매기지 않았습니다. 데스크톱은 1440 × 900, 휴대폰은 390 × 844에서 Chromium으로 촬영했습니다.

## [06 팀 홈](evidence/desk-ko.png)

수량을 바꿀 때마다 직전 예상액과 가격 영향을 기억해야 했습니다.

1. 네 수량의 예상액과 가격 영향을 열로 맞추고 선택한 값은 체크 표시로도 구분합니다.  [Impeccable](https://github.com/pbakaus/impeccable)
2. 직접 새 조회를 요청해도 직전 값과 블록은 남습니다. 실패 시 이전 값임을 표시합니다.  [Voxyz](https://x.com/Voxyz_ai/status/2138356949754286327)
3. 판단 기록에서 복기할 건만 모으거나 첫 기록을 작성할 수 있습니다.  [Linear Inbox](https://linear.app/docs/inbox)

## [07 직원 업무 공간](evidence/profile.png)

직원의 지침을 읽은 뒤 실제 질문과 계산 근거를 붙이려면 화면을 옮겨야 했습니다.

1. 담당자별로 독립된 질문 초안을 유지하고 담당 도구로 바로 연결합니다.  [Tower](https://www.moatai.io/product/tower-screen-01-agent-home-finance-2026-07-17.png)
2. 입력 옆에서 수량을 바꾸고 결과를 확인한 뒤 근거 포함 여부를 직접 고릅니다.  [Taste](https://github.com/Leonxlnx/taste-skill)
3. 같은 직원과 나눈 대화와 저장한 회의를 한 목록에서 다시 엽니다.  [Notion Tasks](https://www.notion.com/help/home-and-my-tasks)

## [08 픽셀 오피스](evidence/pixel-ten.png)

열 명의 자리와 단가 비교, 검토 요청이 분리되어 있었습니다.

1. 방향키로 가까운 자리로 이동합니다. 휴대폰에서는 전체 좌석을 먼저 맞추고 명단으로도 선택합니다.  [WAI Grid](https://www.w3.org/WAI/ARIA/apg/patterns/grid/)
2. 네 수량의 평균 단가, 수령액과 가격 영향을 비교합니다. 수수료가 반영된 항목을 따로 적었습니다.  [Price impact](https://support.uniswap.org/hc/en-us/articles/8671539602317-What-is-Price-Impact)
3. 선택 행과 직원 패널의 수량이 함께 바뀝니다. 회의에도 그 수량과 블록 정보가 이어집니다.  [Taste](https://github.com/Leonxlnx/taste-skill)
4. 배치 편집 중 직전 자리 교환을 취소할 수 있습니다.  [Voxyz](https://x.com/Voxyz_ai/status/2138356949754286327)

## [09 유동성 비교](evidence/pool.png)

수령액이 줄어드는 원인과 선택한 수량 대비 차이가 분리돼 있지 않았습니다.

1. 현물가 환산액에서 0.25% 수수료와 가격 영향 금액을 따로 빼서 예상 수령액을 보여 줍니다.  [PancakeSwap V2](https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade)
2. 선택한 행을 기준으로 나머지 세 단가의 차이를 부호와 함께 표시합니다.  [Impeccable](https://github.com/pbakaus/impeccable)
3. 선택한 수량을 비교 안건에 넣어 팀 회의로 이어 갑니다. 블록과 계산 근거도 확인할 수 있습니다.  [Notion Meeting Notes](https://www.notion.com/help/ai-meeting-notes)

## [10 모바일 회의](evidence/review-mobile.png)

좁은 화면에서 두 수량의 차이를 암산하고 발언과 계산을 구분해야 했습니다.

1. 비교 안건을 제안하고 참석자를 변경할 수 있습니다. 근거 첨부도 직접 선택합니다.  [Notion Meeting Notes](https://www.notion.com/help/ai-meeting-notes)
2. 두 평균 단가의 차액과 가격 영향의 차이(%p)를 같은 표에 넣었습니다.  [Taste](https://github.com/Leonxlnx/taste-skill)
3. 역할별 검토를 접고 펼칩니다. 동작 줄이기 설정을 따릅니다.  [Emil](https://github.com/emilkowalski/skills)
4. 수동 전송과 미주문 안내를 하단 동작 바로 위에 고정했습니다.  [ThinkUI](https://github.com/Dionisselami/thinkui)

## 검증 방법

[브라우저 검사 기록](evidence/desk-checks.txt)에 공개 BSC 읽기와 로컬 검사를 나눠 기록했습니다. PNG는 저장된 실제 조회를 입력으로 쓴 오프라인 시연입니다. 가격 영향은 단일 풀 계산이며 거래 체결을 보장하지 않습니다. 공개 페이지에서 대화는 체험용이고 주문은 실행하지 않습니다.

```sh
cd apps/assistant
npm run demo:watch
node check-seats.mjs
BASE=https://mycyi1994-hash.github.io/PROJECT-BANNS/ npm run test:desk
```

## 참고한 자료와 적용 범위

- [MoatAI](https://www.moatai.io/)의 팀원 명부, 금융 담당자 홈, 관계도와 도면 보기를 살폈습니다. 직원과 연결된 문서를 읽는 구조를 택했습니다. 지식 그래프와 직급 진행 표시를 추가할 근거는 없었습니다.
- [Linear Inbox](https://linear.app/docs/inbox), [Peek](https://linear.app/docs/peek), [Filters](https://linear.app/docs/filters)와 Notion의 [보기](https://www.notion.com/help/views-filters-and-sorts), [할 일](https://www.notion.com/help/home-and-my-tasks)을 대조했습니다. 대기 목록은 한 줄에서 주체와 문서를 확인할 수 있게 정리하고 상세 내용은 선택 후에 보여 줍니다.
- [Mazi가 소개한 목록](https://x.com/maziinspo/status/2138274207863861461)과 직접 지정한 다섯 저장소의 중복을 합치면 12개입니다. 아래는 참고한 공개 가이드 및 예제입니다. 인증이 필요한 ThinkUI 화면 검색과 Animatix 라이브러리 코드는 사용하지 않았습니다.

| 자료 | 검토 결과 |
|---|---|
| [ThinkUI](https://github.com/Dionisselami/thinkui) | 빈 상태, 오류, 초안 복구와 선택을 검토했습니다. 공개된 anti-slop과 UI taste 지침도 참고했습니다. |
| [Animatix Skill](https://github.com/Dionisselami/animatix-skill) | [Tactile controls](https://animatix.dev/resources/tactile-controls)의 누름 피드백을 참고했습니다. 네이티브 컨트롤과 CSS로 동작을 구현했습니다. |
| [Taste](https://github.com/Leonxlnx/taste-skill) | 입력 옆에서 바뀌는 결과를 보게 했습니다. 큰 지표 카드와 중복 현황표를 피했습니다. |
| [Impeccable](https://github.com/pbakaus/impeccable) | 세로 정렬, 상태 기호, 저대비 텍스트, 숫자 폭과 터치 영역을 점검했습니다. |
| [Emil](https://github.com/emilkowalski/skills) | 키보드 이동, 짧은 전환과 동작 줄이기를 적용하고 break-ui 및 fix-layout-shift 관점에서 확인했습니다. |
| [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | 작은 화면의 조작 범위, 포커스, 체크박스의 레이블과 한글 입력을 검토했습니다. |
| [Frontend Design](https://github.com/anthropics/skills) | 제품의 개성을 직원 초상과 서울 오피스 도트 그림에 집중했습니다. 업무 내용은 산세리프로 읽습니다. |
| [Awesome Design MD](https://github.com/VoltAgent/awesome-design-md) | 컴포넌트의 타이포그래피와 간격을 대조했습니다. 타사 디자인 체계 전체를 이식하지 않았습니다. |
| [Hallmark](https://github.com/Nutlope/hallmark) | 맥락이 없는 설명 문구와 장식용 상태 표시를 줄였습니다. |
| [Logo Design](https://github.com/kaankiziltug/logo-design-skill) | 축소한 크기에서 두 기존 로고가 구분되는지 검토했습니다. 로고는 유지했습니다. |
| [Dimensional Drawing](https://github.com/enesozturk/dimensional-drawing) | 픽셀 좌석의 깊이와 이름표 위치를 검토했습니다. 회전하는 도면과 3D 장식은 제외했습니다. |
| [GSAP](https://github.com/greensock/gsap-skills) | 성능 관련 가이드를 검토했습니다. 단순 피드백은 CSS로 충분해 새 런타임 의존성은 추가하지 않았습니다. |

### [Voxyz의 20개 사례](https://x.com/Voxyz_ai/status/2138356949754286327)

아래 표는 양쪽 제품에서 선택한 방법과 생략한 이유를 함께 남깁니다. 기존에 있던 기능은 유지로 구분했습니다.

| 사례 | 판단 |
|---|---|
| 01 낙관적 갱신, 03 되돌리기 | 로컬 선택과 자리 이동만 즉시 반영합니다. 직전 자리 교환을 되돌릴 수 있습니다. 승인이나 체인 조회는 성공을 미리 표시하지 않습니다. |
| 02 선택 즉시 업로드 | 문서 업로드가 없는 화면이라 적용하지 않았습니다. |
| 04 로딩 뼈대, 05 이전 결과 유지 | BANNS는 이미 있는 수치를 남기고 요청 상태를 구분합니다. 즉시 읽는 로컬 목록에 가짜 로딩을 넣지 않았습니다. |
| 06 가리킬 때 미리 가져오기, 10 다음 항목 선조회 | 문서와 미리보기는 이미 기기에 있습니다. 외부 조회와 유료 요청은 사용자가 실행합니다. |
| 07 누름 상태 | 좌석 선택, 체크박스와 행의 즉각적인 피드백을 유지하거나 보강했습니다. |
| 08 응답 스트리밍, 09 작업 단계, 16 남은 시간 | TAO에서 실제 발언 완료 수를 표시합니다. 모의 타이핑과 임의의 남은 시간은 생략했습니다. |
| 11 저해상도 이미지 전환, 18 레이아웃 이동 방지 | 초상과 도트 장면의 크기는 먼저 정합니다. 도트가 흐려지는 확대 효과는 제외했습니다. |
| 12 실시간 검색, 19 명령 팔레트 | 기존 Ctrl/⌘ K 검색의 한글 조합과 방향키를 재검사하고 문서 이동과 사이드바 단축키를 추가했습니다. |
| 13 이동 대기, 15 지연 로드 | 기존 오피스 지연 로딩과 안내를 유지합니다. 짧은 전환에 추가 대기 화면은 넣지 않았습니다. |
| 14 가상 목록 | 10명 규모의 명부는 모두 탐색 가능하게 둡니다. |
| 17 백그라운드 작업 | 저장, 결재, 송신을 자동으로 시작하지 않습니다. |
| 20 화면 전환 | 짧은 상태 전환만 사용합니다. 동작 줄이기 설정을 따릅니다. |
