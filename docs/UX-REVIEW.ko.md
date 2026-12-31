# BANNS 디자인 재검토

[기존 화면과 참고 자료](https://github.com/mycyi1994-hash/PROJECT-BANNS/blob/9c87ef525789414d7b4120f6cab5f53792dee2e5/docs/UX-REVIEW.ko.md)에서 이어지는 검토입니다. **화면 9개, 개선 68건.** 공통 구현은 한 번만 집계했습니다. 번호는 두 제품에 걸친 고유 번호이며 각 표에 실제 변경과 재현 기준을 적었습니다. 기준 한 행이 자동 테스트 한 건을 뜻하지는 않습니다.

직원과 업무를 먼저 읽고 선택한 자리에서 다음 동작을 할 수 있도록 구성했습니다. 명부와 오피스에는 픽셀 초상을 유지하고, 문서와 수치는 Pretendard로 조판했습니다.

BANNS 화면은 저장된 BSC 조회와 추정 견적을 사용했습니다. 브라우저의 공개 RPC 읽기 및 테스트넷 영수증 확인은 별도로 수행했습니다. 대화는 시연 경로이며 서명이나 주문을 실행하지 않았습니다.

## 재채점

구현에 참여하지 않은 AI 검토 에이전트 두 개가 01–10과 11–21을 나눠 평가했습니다. 각 화면은 한 에이전트가 세 시점의 캡처를 비교했습니다. 외부 심사위원 평가나 실사용자 과업 성공률로 해석할 수 없습니다.

정보 위계 · 가독성 · 정렬과 간격 · 다음 행동의 명확성 · 픽셀과 업무 화면의 일관성 순으로 각 20점입니다. 20은 뚜렷한 결함을 찾지 못한 경우, 18은 작은 흠, 16은 눈에 띄는 불편, 14는 반복되는 불편, 12 이하는 과업을 가로막는 결함입니다. 04·10·21은 390×844, 나머지는 1440×900입니다. 이전 점수도 이번 기준으로 다시 매겼습니다.

| 화면 | 이전 | 1차 | 재검토 | 최종 세부점수 |
| --- | --- | --- | --- | --- |
| [06 BANNS · 트레이딩 데스크](evidence/desk-ko.png) | 83 | 93 | 94 | 19 / 18 / 19 / 19 / 19 |
| [07 BANNS · 담당자 검토](evidence/profile.png) | 88 | 93 | 94 | 19 / 19 / 19 / 19 / 18 |
| [08 BANNS · 픽셀 오피스](evidence/pixel-ten.png) | 87 | 89 | 93 | 18 / 19 / 19 / 18 / 19 |
| [09 BANNS · 유동성 비교](evidence/pool.png) | 88 | 90 | 92 | 19 / 19 / 18 / 18 / 18 |
| [10 BANNS · 모바일 회의](evidence/review-mobile.png) | 88 | 91 | 92 | 19 / 18 / 18 / 18 / 19 |
| [16 BANNS · 팀 관리](evidence/team.png) | 82 | 92 | 94 | 19 / 18 / 19 / 19 / 19 |
| [17 BANNS · 조직 템플릿](evidence/template.png) | 84 | 91 | 95 | 19 / 19 / 19 / 19 / 19 |
| [18 BANNS · 금고 검증](evidence/vault-ko.png) | 81 | 93 | 94 | 19 / 19 / 19 / 18 / 19 |
| [21 BANNS · 모바일 오피스](evidence/seat-picker.png) | 81 | 89 | 92 | 18 / 18 / 18 / 19 / 19 |
| 단순평균 | 84.7 | 91.2 | 93.3 |  |

## 1차 수정 후 다시 손본 곳

- **08 BANNS · 픽셀 오피스**　가격 영향 막대가 숫자 바로 아래에서 오른쪽으로 정렬돼 일부 숫자에만 밑줄이 그어진 것처럼 보인다. 가격 영향 막대의 시작점을 맞추고 수치 왼쪽에 배치해 네 수량의 차이를 비교하기 쉽다. 오른쪽에도 저장 시각이 보인다.
- **21 BANNS · 모바일 오피스**　창가 세 번째인 루나가 선택 목록에서는 첫 번째다. 좌석과 목록의 순서가 달라 위치로 찾기 어렵다. 두 줄의 팀원 목록이 좌석 순서와 맞고, 예상 수령액과 함께 저장된 시세의 조회 시각도 보인다.

## 개선 목록과 남은 문제

### 공통 탐색과 프레임

| 번호 | 문제 | 적용한 변경 | 확인 방법 | 구현 |
| --- | --- | --- | --- | --- |
| 001 | 홈을 거쳐야 좌석을 찾을 수 있음 | 사이드바에 오피스 진입점을 고정 | 직원 업무 공간에서 한 번에 오피스로 이동 | [workspaceShell.tsx](../apps/assistant/src/desk/workspaceShell.tsx) |
| 002 | 팀원 수와 채용 한도가 다른 화면에 있음 | 명부 상단에 현재 인원과 정원 동시 표기 | 10명일 때 추가 버튼 비활성 상태의 이유가 보임 | [workspaceShell.tsx](../apps/assistant/src/desk/workspaceShell.tsx) |
| 003 | 팀 관리와 채용 아이콘이 비슷하게 붙음 | 관리 동작을 글자로 노출하고 채용 버튼과 분리 | 마우스를 올리지 않고도 관리 진입점 식별 | [workspaceShell.tsx](../apps/assistant/src/desk/workspaceShell.tsx) |
| 004 | 개별 대화가 마우스를 올리기 전엔 보이지 않음 | 명부 행 우측에 대화 바로가기 상시 노출 | 포인터를 치워도 대화 아이콘이 남고 이름과 역할을 가리지 않음 | [workspaceShell.tsx](../apps/assistant/src/desk/workspaceShell.tsx) |
| 005 | 오피스와 직원 선택을 동일한 배경만으로 구분 | 현재 메뉴와 직원의 선택을 각각 표시 | 오피스에서 좌석 변경 시 메뉴와 직원 선택이 함께 남음 | [workspaceShell.tsx](../apps/assistant/src/desk/workspaceShell.tsx) |
| 006 | 모바일에서 검색하려면 명부를 거쳐야 함 | 좁은 화면 제목 옆에 검색 진입점 추가 | 390px 홈에서 서랍을 열지 않고 검색 가능 | [workspaceShell.tsx](../apps/assistant/src/desk/workspaceShell.tsx) |
| 007 | 사이드바 접기 상태가 새로 고칠 때 사라짐 | 기기에서 데스크톱 탐색 폭 설정 복원 | 접은 뒤 다시 열어도 설정 유지, 모바일 명부는 계속 사용 가능 | [workspaceShell.tsx](../apps/assistant/src/desk/workspaceShell.tsx) |
| 008 | 직원 화면에 진입하면 상단 경로에 출발지만 보임 | 상단 경로에 선택 직원의 초상과 이름 추가 | 스크롤을 내려도 현재 직원 확인 | [workspaceShell.tsx](../apps/assistant/src/desk/workspaceShell.tsx) |
| 009 | 검색창과 현재 메뉴가 강조 상자 두 개로 연달아 보임 | 검색 영역을 키보드 단축키가 있는 단순 행으로 통합 | 선택된 행만 강조되고 키보드 포커스는 별도로 구별됨 | [teamHome.css](../apps/assistant/src/desk/teamHome.css) |
| 010 | 메뉴, 명부, 도구의 들여쓰기가 달라 지그재그로 읽힘 | 브랜드와 헤더 높이를 맞추고 탐색 그룹의 텍스트와 아이콘 시작선을 통일 | 그룹 전환 시 주 탐색 시작선 일치 | [teamHome.css](../apps/assistant/src/desk/teamHome.css) |
| 011 | 10명 명부가 화면을 채워 도구가 쉽게 밀림 | 높이에 맞춘 명부 밀도와 짧은 이름의 역할 병렬 배치 | 일반적인 데스크톱 높이에서 도구 노출을 늘리고 모바일 명부는 터치 높이 유지 | [teamHome.css](../apps/assistant/src/desk/teamHome.css) |

### 06 BANNS · 트레이딩 데스크

저장 시각과 ‘오프라인’을 구분해 조회 상태가 눈에 띈다. 예상 수령액 아래에 차액과 가격 영향이 정렬돼 있다. **남은 문제**　0.1과 1 WBNB의 막대 길이가 거의 같아 작은 가격 영향은 수치로 구별해야 한다.

| 번호 | 문제 | 적용한 변경 | 확인 방법 | 구현 |
| --- | --- | --- | --- | --- |
| 012 | 홈의 책상과 인물이 조작 가능한 좌석처럼 보임 | 한강과 교량을 중심으로 TAO는 푸른 저녁, BANNS는 일몰을 픽셀로 그림 | 도시 실루엣과 시간대로 두 홈을 구분하고 좌석 조작은 오피스에서 진행 | [dotWindow.tsx](../apps/assistant/src/desk/dotWindow.tsx) |
| 013 | 휴대폰 배너가 책장과 모니터만 보이는 구도 | 모바일의 사용 가능 폭으로 시점과 랜드마크를 다시 배치 | 320px에서도 타워와 하늘이 제목을 가리지 않음 | [dotWindow.tsx](../apps/assistant/src/desk/dotWindow.tsx) |
| 014 | 팀 이름 아래 큰 오피스 버튼이 주요 작업과 경쟁 | 제목과 부제 아래 짧은 이동 링크로 정리 | 첫 작업까지의 세로 거리 축소, 오피스 바로가기 보존 | [teamHome.css](../apps/assistant/src/desk/teamHome.css) |
| 015 | 그림과 도구 모음이 직접 붙어 화면 전체가 한 덩어리로 보임 | 본문 열에 맞춘 별도 파노라마 영역과 일정한 바깥 여백 | 그림 좌우 끝이 아래 업무 열의 시작과 끝에 맞음 | [teamHome.css](../apps/assistant/src/desk/teamHome.css) |
| 060 | 가격 영향이 수령액에서 두 열이나 떨어져 있음 | 선택한 견적의 평균 단가와 가격 영향을 수령액 바로 아래에 정렬 | 수량을 바꿔도 왼쪽 견적만으로 세 값을 확인 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 061 | 시세 대비 수령액 감소분을 확인하려면 계산기를 열어야 함 | 현물가와 수수료 포함 감소액을 견적에 함께 표시 | 10 WBNB에서 수령액과 감소액 합이 현물가 환산액에 근접 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 062 | 잘못된 매도 수량 오류가 비교표 아래에 표시됨 | 입력 바로 밑에 오류를 표시하고 오류 문구를 필드에 연결 | 0을 입력하고 화면을 스크롤하지 않고 원인 확인 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 063 | 네 기준값 사이의 임의 수량을 입력하면 선택 표시가 모두 사라짐 | 사용자 수량을 오름차순으로 표에 추가하고 선택 표식 유지 | 3 입력 시 1과 10 사이 한 줄 추가 후 10 선택 시 제거 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 064 | 가격 영향 막대가 숫자를 가리고 오른쪽에서 왼쪽으로 자람 | 숫자와 분리해 같은 시작점에서 늘어나는 얇은 막대로 교체 | 정해진 눈금에서 100 WBNB가 가장 길며 숫자를 가리지 않음 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 065 | 기록과 검토 도구 목록의 후속 동작을 알기 어려움 | 도구 이름과 담당자 열을 맞추고 우측 진입 표시를 노출 | 데스크톱과 모바일에서 도구 오른쪽 진입 표시 확인 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 066 | 비교 버튼이 단순 문구처럼 표 하단에 묻혀 있음 | 수수료 설명과 동작을 나누고 외곽선으로 독립된 비교 버튼 구성 | 탭으로 버튼에 진입하고 비교 창을 열 수 있음 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 067 | 오프라인 표시가 조회 시각에 섞임 | 구분선과 대비로 연결 상태를 저장 시각과 분리 | 단일 파일로 실행해 저장 데이터와 오프라인 표시 확인 | [marketHome.css](../apps/assistant/src/desk/marketHome.css) |

### 07 BANNS · 담당자 검토

예상 수령액 바로 아래에 현물 대비 총 차액을 표시해 10 WBNB를 팔 때 덜 받는 금액을 바로 읽을 수 있다. **남은 문제**　수수료와 가격 영향은 비율로만 표시돼 총 차액에서 각각 얼마를 차지하는지 바로 보이지 않는다.

| 번호 | 문제 | 적용한 변경 | 확인 방법 | 구현 |
| --- | --- | --- | --- | --- |
| 068 | 작성 문장이 180자에서 예고 없이 잘림 | 요청 입력란 아래에 작성 글자 수와 한도를 표시 | 입력과 삭제 시 글자 수가 즉시 변경 | [RoleBrief.tsx](../apps/assistant/src/desk/RoleBrief.tsx) |
| 069 | 과거 대화가 없는 직원 공간의 아래쪽이 빈 설명 한 줄로 끝남 | 역할에 맞는 예시 질문을 바로 불러오는 빈 상태 제공 | 루나와 레오의 첫 질문을 비교하고 클릭 시 초안에 입력 | [RoleBrief.tsx](../apps/assistant/src/desk/RoleBrief.tsx) |
| 070 | 직접 적은 요청을 초기화하려면 여러 줄을 선택해야 함 | 요청만 지우고 방금 지운 내용을 복원하는 작업 제공 | 초기화와 복원 후 다른 직원의 입력이 유지 | [RoleBrief.tsx](../apps/assistant/src/desk/RoleBrief.tsx) |
| 071 | 거래 비교에 필요한 현물 대비 단가 차이가 없음 | 현물 단가와 평균 단가 차액을 근거 옆에 표시 | 10 WBNB의 단가 차이가 음수로 표시 | [RoleBrief.tsx](../apps/assistant/src/desk/RoleBrief.tsx) |
| 072 | 수량 변경이 키보드 입력에만 의존 | 추천 매도 수량 네 가지를 근거 영역 안에서 조정 | 수량 선택 시 근거 숫자와 실제 첨부 내용 일치 | [RoleBrief.tsx](../apps/assistant/src/desk/RoleBrief.tsx) |
| 073 | 체크 해제해도 근거가 첨부되는 것처럼 보임 | 근거 열에 첨부와 참고 전용 상태를 분리 | 체크를 해제하고 참고 전용 상태 확인 | [RoleBrief.tsx](../apps/assistant/src/desk/RoleBrief.tsx) |
| 074 | 제출 기능과 근거 체크박스가 무관하게 떨어져 있음 | 요청 입력과 첨부를 한 영역에 묶고 실행 버튼을 실제 작성 위치에 정렬 | 모바일에서도 전송 전 첨부 상태와 실행 버튼이 나란한 영역에 노출 | [RoleBrief.tsx](../apps/assistant/src/desk/RoleBrief.tsx) |
| 075 | 총수령액 차이를 물어도 단가 차이만 보임 | 수량과 원래 현물가로 계산한 총 차액을 수령액 바로 아래에 표시 | 저장된 10 WBNB 견적에서 약 −15.2078 USDT, 0 입력 시 금액 없음 | [RoleBrief.tsx](../apps/assistant/src/desk/RoleBrief.tsx) |

### 08 BANNS · 픽셀 오피스

가격 영향 막대의 시작점을 맞추고 수치 왼쪽에 배치해 네 수량의 차이를 비교하기 쉽다. 오른쪽에도 저장 시각이 보인다. **남은 문제**　표의 선택 행은 체크로 표시되지만 다른 행도 선택할 수 있다는 단서는 약하다.

| 번호 | 문제 | 적용한 변경 | 확인 방법 | 구현 |
| --- | --- | --- | --- | --- |
| 031 | 창밖 시각이 바뀌어도 책상과 얼굴의 빛 색이 따라 바뀌지 않습니다. | 창의 아침·노을·심야에 맞춰 상판 모서리와 머리카락의 역광, 화면 반사광의 색을 바꿉니다. | 창밖 풍경 세 가지에서 같은 좌석의 빛 색과 화면 밝기를 비교합니다. | [pixels.ts](../apps/assistant/src/desk/floor/pixels.ts) |
| 032 | 의자와 책상 아래의 둥근 그림자가 바닥 위에 뜬 것처럼 보입니다. | 책상 폭을 따라 짠 러그와 다리 아래의 접지 그림자를 픽셀로 그립니다. | 앞줄 책상 아래에 러그의 가장자리와 발 밑 그림자가 구분됩니다. | [pixels.ts](../apps/assistant/src/desk/floor/pixels.ts) |
| 033 | 특정 좌석으로 이동하면 헤드셋이 다른 사람에게 옮겨 갑니다. | 헤드셋과 개인 소품을 좌석 번호가 아닌 직원 외형에 연결합니다. | 루나와 레오의 자리를 바꾼 뒤 안경과 헤드셋이 직원을 따라갑니다. | [pixels.ts](../apps/assistant/src/desk/floor/pixels.ts) |
| 034 | 모든 이름이 액자 안에 들어 있어 장면보다 이름표가 먼저 보입니다. | 일반 이름은 바닥 위의 텍스트로 두고 선택 좌석과 키보드 포커스만 강조합니다. | 기본 배치에서 이름 5개 또는 10개 중 선택한 한 곳만 강조되며 키보드 이동을 구분합니다. | [office.css](../apps/assistant/src/desk/floor/office.css) |
| 035 | 창과 직원 정보가 서로 다른 둥근 카드로 나열됩니다. | 장면은 얇은 한 겹의 테두리만 남기고 직원 정보는 배경과 이어지는 옆 칼럼으로 정리합니다. | 넓은 화면에서는 두 칼럼의 첫 줄과 마지막 동작이 맞고 좁은 화면은 한 열로 쌓입니다. | [office.css](../apps/assistant/src/desk/floor/office.css) |
| 036 | 일을 맡길 때 사진이나 이름으로 직원 공간을 열 수 있는지 모호합니다. | 이름 옆에 업무 공간으로 이어지는 화살표를 붙이고 마우스와 포커스에서 이름을 강조합니다. | 이름을 누르면 해당 직원의 공간으로 연결되고 대화는 독립적으로 열립니다. | [office.tsx](../apps/assistant/src/desk/floor/office.tsx) |
| 037 | 오피스에서 확대 후 설정을 닫으면 원래 배율을 복원할 방법이 드러나지 않습니다. | 확대된 상태에서만 장면 안에 전체 보기 단축 동작을 제공합니다. | 설정을 닫은 뒤 전체 보기로 모든 좌석이 다시 보입니다. | [office.tsx](../apps/assistant/src/desk/floor/office.tsx) |
| 076 | 선택한 수량의 예상 수령액과 가격 영향의 숫자 크기가 비슷합니다. | 예상 수령액을 중심에 크게 놓고 가격 영향은 그 아래 같은 기준선에 맞춥니다. | 10 WBNB 선택 시 4,680.7638 USDT를 먼저 확인하고 0.074033%가 이어집니다. | [office.css](../apps/assistant/src/desk/floor/office.css) |
| 077 | 가격 영향의 자릿수가 비슷해 수량이 커질수록 달라지는 정도를 바로 비교하기 어렵습니다. | 100 WBNB의 영향을 기준으로 숫자 왼쪽에 같은 길이의 배경 막대와 비례선을 배치 | 100 WBNB의 선이 가장 길고 10 WBNB는 약 10분의 1입니다. | [office.css](../apps/assistant/src/desk/floor/office.css) · [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 078 | 오피스 오른쪽에서 추정치의 기준 시각을 알 수 없음 | 유동성 담당자의 도구 아래에 블록 시각을 UTC로 표기 | 표와 담당자 영역에서 같은 시각 확인 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |

### 09 BANNS · 유동성 비교

그래프에 단가 범위와 선택 수량 10이 표시돼 표의 기준 행과 연결된다. 총 차감액과 수수료 비중도 각각 읽을 수 있다. **남은 문제**　그래프의 단가 눈금과 표 머리글이 작고 가까워 빠르게 훑을 때 구분이 약하다.

| 번호 | 문제 | 적용한 변경 | 확인 방법 | 구현 |
| --- | --- | --- | --- | --- |
| 079 | 선택한 수량의 단가가 표 밑 문장에 숨어 있음 | 기준 단가와 현물 단가를 비교표 상단에 함께 배치 | 10 WBNB의 평균 단가를 표를 읽기 전에 확인 | [Evidence.tsx](../apps/assistant/src/desk/Evidence.tsx) |
| 080 | 입력값과 단위가 서로 떨어져 있음 | 매도 수량의 WBNB 단위를 입력 영역 안에 고정 | 긴 수량을 넣어도 단위와 값이 겹치지 않음 | [Evidence.tsx](../apps/assistant/src/desk/Evidence.tsx) |
| 081 | 비용 항목을 직접 더해야 전체 비용이 나옴 | 현물가 대비 총 차감액과 수수료 비중을 산출 | 수수료와 가격 영향의 합이 총 차감액과 반올림 허용 범위 내 일치 | [Evidence.tsx](../apps/assistant/src/desk/Evidence.tsx) |
| 082 | 단가 차이 칸의 체크 아이콘이 금액 표시와 충돌 | 선택 표식을 수량 옆에 두고 금액 자리에는 기준임을 명시 | 선택 후 기준과 양·음수 값이 같은 열에 정렬 | [Evidence.tsx](../apps/assistant/src/desk/Evidence.tsx) |
| 083 | 가격 영향이 수량에 따라 커지는 양상을 숫자만으로 해석해야 함 | 풀 준비금에서 실제 계산한 수량별 단가 곡선을 표에 결합 | 입력 수량이 변경되면 곡선 위 선택 지점과 범위가 갱신 | [Evidence.tsx](../apps/assistant/src/desk/Evidence.tsx) |
| 084 | 비용 설명이 길어 출처를 찾기 어려움 | 기본 가정은 요약하고 정확한 수치와 계약 링크를 출처 영역에 배치 | 산출 근거에서 블록 시각과 풀 계약에 접근 | [Evidence.tsx](../apps/assistant/src/desk/Evidence.tsx) |
| 085 | 선의 높이로 단가 변화 폭을 가늠하기 어려움 | 계산된 단가 범위의 양 끝값을 추가하고 겹치지 않는 위치에 선택 수량 눈금 표시 | 10 WBNB를 골라 왼쪽 단가 눈금과 선택점 대조 | [Evidence.tsx](../apps/assistant/src/desk/Evidence.tsx) |

### 10 BANNS · 모바일 회의

‘참석자 3명’ 옆에 이름을 표시해 아래 담당자별 의견과 연결하기 쉽다. 수량별 가격 영향과 차이도 한 표에서 읽힌다. **남은 문제**　이름 옆 화살표가 명단 확인용인지 참석자 변경용인지 문구만으로는 구별하기 어렵다.

| 번호 | 문제 | 적용한 변경 | 확인 방법 | 구현 |
| --- | --- | --- | --- | --- |
| 086 | 안건 작성 중 비교가 인식됐는지 모호함 | 인식한 두 수량을 근거 영역 제목에 표시 | 안건에 10 및 100 WBNB 입력 시 인식 결과 확인 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 087 | 가격·영향 차이 행의 단위가 일관되지 않음 | 표의 단위와 차액 행의 부호 및 읽기 순서를 분리 | 단가는 USDT, 영향 차이는 %p로 표시 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 088 | 참석자 초상이 겹쳐 작은 화면에서 인원 구성이 불명확 | 중첩된 얼굴 대신 참석자 이름과 전체 수를 선택 버튼에 연결 | 명단을 열기 전 참가자가 보이고 변경 후 즉시 반영 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 089 | 모바일 회의표가 숫자와 회색 문장으로만 이어짐 | 수량 비교 영역을 하나의 계산서로 묶고 원본 조회 근거는 아래에 독립 배치 | 근거를 펼쳐도 비교표 레이아웃 유지 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 090 | 역할별 검토가 실제 대화 답변처럼 보임 | 추정치와 입력된 지침에 기반한 검토 항목임을 안내하고 이름과 역할을 같은 줄로 압축 | 참석자별 체크 내용과 발송 버튼이 구분됨 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 091 | 글자 제한이 표시되지 않고 입력창 크기 조절 장식이 노출됨 | 안건 편집 한도를 표시하고 두 줄을 넘으면 자동으로 확장 | 긴 한국어 안건 입력 시 텍스트 박스만 확장되고 동작은 고정 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |

### 16 BANNS · 팀 관리

검색과 정원 정보가 보이고 ‘담당 도구’ 열 덕분에 팀원별 도구와 대화·설정을 구별하기 쉽다. **남은 문제**　추가 가능한 인원 수가 검색창 옆 좁은 공간에 작은 글씨로 붙어 있다.

| 번호 | 문제 | 적용한 변경 | 확인 방법 | 구현 |
| --- | --- | --- | --- | --- |
| 115 | 추가 가능한 인원을 알 수 없음 | 현재 인원과 잔여 정원을 명부에 표시 | 열 명에서 정원이 찼다는 안내와 비활성 추가 버튼을 확인 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 116 | 도구와 설정이 동일한 모양의 아이콘만으로 나열됨 | 명부 중앙에 담당 도구 열과 제목을 추가하고 대화와 설정에 동작명을 배치 | 루나와 노아의 담당 도구와 작업을 비교 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 117 | 10인 팀에서 원하는 담당자를 직접 찾아야 함 | 이름·역할·도구명을 함께 찾는 필터와 검색 초기화 제공 | 검색 결과 없음에서 바로 전체 목록 복원 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |

### 17 BANNS · 조직 템플릿

변경 후 열 명의 직무를 미리 보고, 적용 전에 초기화할 항목과 유지할 기록을 두 줄로 대조할 수 있다. **남은 문제**　선택한 템플릿과 다른 두 옵션의 구분이 배경과 테두리의 색에 의존한다.

| 번호 | 문제 | 적용한 변경 | 확인 방법 | 구현 |
| --- | --- | --- | --- | --- |
| 118 | 템플릿 인원수만 보고 바뀔 역할을 알 수 없음 | 선택한 템플릿의 직원 이름과 담당 역할을 미리보기로 제공 | 3인과 10인을 고르면 역할 명단이 달라짐 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 119 | 템플릿 변경 전후의 차이를 사용자가 계산해야 함 | 현재 인원과 선택 후 인원 및 변경 규모를 비교 | 5명에서 10명을 선택하면 5명 증가 표시 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |
| 120 | 초기화되는 설정을 포괄적으로만 경고함 | 적용 버튼 위에 초기화 항목과 유지 항목을 두 줄로 나눠 표시 | 초안 및 자리 초기화와 기록 유지 안내를 확인 | [TradingDesk.tsx](../apps/assistant/src/desk/TradingDesk.tsx) |

### 18 BANNS · 금고 검증

오프라인 상태와 블록 번호를 분명히 표시하고 수신처별 지급 결과를 같은 위치에 맞췄다. **남은 문제**　블록 번호 옆의 축약값에는 거래 해시인지 수신 주소인지 설명이 없다.

| 번호 | 문제 | 적용한 변경 | 확인 방법 | 구현 |
| --- | --- | --- | --- | --- |
| 121 | 금고 검증의 두 거래를 연결하는 계약이 보이지 않음 | 금고 계약의 실제 축약 주소와 탐색기 링크를 한 행에 표시 | 계약 주소를 눌러 두 영수증의 공통 수신 계약 링크 확인 | [Evidence.tsx](../apps/assistant/src/desk/Evidence.tsx) |
| 122 | 블록과 상태 코드, 거래 해시가 한 문장에 섞여 있음 | 결과와 상태 코드를 같은 열에 정렬하고 블록 번호에 항목명을 붙여 해시와 분리 | 성공 0x1과 실패 0x0을 같은 열에서 확인 | [Evidence.tsx](../apps/assistant/src/desk/Evidence.tsx) |
| 123 | 실패 사유가 온체인 검증 결과로 읽힐 여지가 있음 | 영수증으로 확인된 상태와 배포 기록에 따른 정책 해석을 분리 | 실패 사유 출처가 별도 제목 아래에 표시 | [Evidence.tsx](../apps/assistant/src/desk/Evidence.tsx) |
| 124 | 거래 결과 설명과 방어 테스트 진입이 이어져 있음 | 계약 확인과 별도 방어 테스트 동작을 분리 | 모바일에서 탐색기와 방어 테스트 목적을 구분 | [Evidence.tsx](../apps/assistant/src/desk/Evidence.tsx) |

### 21 BANNS · 모바일 오피스

두 줄의 팀원 목록이 좌석 순서와 맞고, 예상 수령액과 함께 저장된 시세의 조회 시각도 보인다. **남은 문제**　390×844 화면에서 검토 버튼 아래 여백이 약 9픽셀로 좁다.

| 번호 | 문제 | 적용한 변경 | 확인 방법 | 구현 |
| --- | --- | --- | --- | --- |
| 136 | 휴대폰에서 비교표의 평균 단가 열이 숨겨집니다. | 수령액 아래에 두 번째 줄로 평균 단가를 넣고 단위를 함께 표시합니다. | 320px와 390px에서 평균 단가와 예상 수령액을 동시에 읽습니다. | [office.css](../apps/assistant/src/desk/floor/office.css) |
| 137 | 휴대폰 명부의 끝이 잘려 누가 더 있는지 알기 어렵습니다. | 좁은 화면에는 명부를 최대 다섯 명씩 나눠 모든 직원이 보이는 격자로 표시합니다. | 390px, 10인 팀에서 좌우 스크롤 없이 마지막 직원도 선택됩니다. | [office.css](../apps/assistant/src/desk/floor/office.css) |
| 138 | 휴대폰에서 작은 이름표와 명부에 직원 이름이 중복됩니다. | 작은 장면에서는 현재 선택되거나 조작 중인 자리만 이름을 표시하고 아래에 전체 명부를 둡니다. | 열 명 장면에서 이름이 다른 직원 얼굴 위를 덮지 않습니다. | [office.css](../apps/assistant/src/desk/floor/office.css) |
| 139 | 이름 목록과 창가 좌석의 순서가 다름 | 모바일 초상을 화면 위쪽부터 한 줄씩 실제 좌석 순으로 정렬 | 좌석을 바꾼 뒤에도 첫째 줄과 둘째 줄 직원 순서가 일치 | [office.tsx](../apps/assistant/src/desk/floor/office.tsx) |

## 이전 검토에서 사용한 자료와 적용 범위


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
