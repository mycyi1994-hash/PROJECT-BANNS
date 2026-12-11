export type Approval = {
  title: string;
  rows: [string, string][];
  reason: string;
  status: "pending" | "approved" | "objected";
  /** What the toast says once approved. */
  done: string;
  /** Label on the approve button. */
  cta?: string;
};

export type CalendarItem = { time: string; title: string; note: string; level: 1 | 2 | 3 };

export type Msg = {
  id: string;
  role: "user" | "assistant";
  text: string;
  mode?: "빠름" | "전문가";
  seconds?: number;
  voice?: boolean;
  approval?: Approval;
  calendar?: CalendarItem[];
};

export type Conversation = {
  id: string;
  title: string;
  when: string;
  pinned?: boolean;
  voice?: boolean;
  messages: Msg[];
};

export type Task = {
  id: string;
  title: string;
  schedule: string;
  next: string;
  on: boolean;
};

export type Companion = {
  id: string;
  name: string;
  role: string;
  color: string;
  bg: [string, string];
  greeting: string;
};

let n = 0;
export const uid = () => `${Date.now().toString(36)}-${(n++).toString(36)}`;

export const companions: Companion[] = [
  {
    id: "bibi",
    name: "비비",
    role: "투자 선생님 · 쉽게 설명해요",
    color: "#f3ba2f",
    bg: ["#fff1c2", "#fffdf6"],
    greeting: "안녕! 오늘은 뭐가 궁금해?",
  },
  {
    id: "dodo",
    name: "도도",
    role: "일정 비서 · 먼저 알려줘요",
    color: "#ffd66b",
    bg: ["#ffeedd", "#fffaf4"],
    greeting: "오늘 일정 세 개 있어요. 들어볼래요?",
  },
  {
    id: "kai",
    name: "카이",
    role: "리스크 매니저 · 냉정하게 말해요",
    color: "#d5d8de",
    bg: ["#eceef2", "#fafafb"],
    greeting: "포지션부터 봅시다.",
  },
];

export const seedTasks: Task[] = [
  { id: "t1", title: "아침 경제 일정 브리핑", schedule: "평일 오전 8:00", next: "내일 오전 8:00", on: true },
  { id: "t2", title: "FOMC 발표 30분 전 알림", schedule: "12월 17일 오전 3:30", next: "6일 후", on: true },
  { id: "t3", title: "주간 매매 성향 리포트", schedule: "매주 일요일 오후 9:00", next: "일요일 오후 9:00", on: true },
  { id: "t4", title: "BTC 9만 달러 돌파 시 알림", schedule: "조건 충족 시", next: "대기 중", on: false },
];

const calendar: CalendarItem[] = [
  { time: "22:30", title: "미국 소비자물가지수(CPI)", note: "물가가 예상보다 높으면 금리 인하가 늦어질 수 있어요.", level: 3 },
  { time: "22:30", title: "미국 신규 실업수당 청구", note: "고용이 약해지는 신호인지 보는 숫자예요.", level: 2 },
  { time: "03:00", title: "미국 30년물 국채 입찰", note: "수요가 약하면 장기 금리가 오를 수 있어요.", level: 1 },
];

export const seedConversations: Conversation[] = [
  {
    id: "c1",
    title: "오늘 밤 CPI 쉽게 설명",
    when: "어제",
    pinned: true,
    messages: [
      { id: "m1", role: "user", text: "오늘 밤에 뭐 중요한 거 있어?" },
      {
        id: "m2",
        role: "assistant",
        mode: "빠름",
        seconds: 2.1,
        text: "오늘 밤 한국 시간으로 중요한 발표가 세 개 있어요. 가장 큰 건 10시 30분 미국 물가 발표예요.\n\n물가가 예상보다 높게 나오면 금리를 내리는 시점이 늦어질 수 있어서, 주식과 코인이 같이 흔들리는 경우가 많아요.",
        calendar,
      },
    ],
  },
  { id: "c2", title: "내 매매 습관 분석", when: "오후 10:51", messages: [] },
  { id: "c3", title: "ETH 롱 포지션 점검", when: "오후 10:47", voice: true, messages: [] },
  { id: "c4", title: "엔비디아 실적 발표 정리", when: "일요일", messages: [] },
  { id: "c5", title: "월급 들어오면 자동 적립", when: "일요일", messages: [] },
  { id: "c6", title: "금리 인하가 코인에 미치는 영향", when: "12월 3일", messages: [] },
];

export const suggestions = [
  "오늘 밤 중요한 경제 일정 알려줘",
  "내 최근 매매 습관 분석해줘",
  "친구한테 50 USDC 보내줘",
  "금리 인하가 뭔지 쉽게 설명해줘",
];

type Reply = Omit<Msg, "id" | "role">;

export function replyFor(input: string, expert: boolean): Reply {
  const q = input.replace(/\s/g, "");
  const mode = expert ? "전문가" : "빠름";
  const seconds = +(expert ? 9 + Math.random() * 7 : 1.2 + Math.random() * 2).toFixed(2);

  if (/규칙/.test(q)) {
    return {
      mode,
      seconds,
      text: "좋아요. 이렇게 걸어둘게요. 서명하면 제 말이 아니라 금고가 직접 막아요. 제가 실수하거나 누가 저를 속여도 못 풀어요.\n\n## 걸어둘 규칙\n- 손실로 끝난 거래 뒤 30분 동안 새 주문 막기\n- 이 30분 동안은 포지션 정리(청산)만 허용\n- 규칙을 풀려면 24시간 기다린 뒤 다시 서명",
      approval: {
        title: "규칙 서명 요청",
        rows: [
          ["규칙", "손실 후 30분 주문 금지"],
          ["적용 범위", "현물 · 선물 전체"],
          ["해제 조건", "24시간 대기 후 재서명"],
          ["기록", "BNB Chain 금고에 저장"],
        ],
        reason: "최근 30일 동안 손실 직후 30분 안에 들어간 거래 9건 중 7건이 손실이었어요.",
        status: "pending",
        done: "규칙을 걸었어요. 이제 손실 직후 주문은 금고가 막아요.",
        cta: "길게 눌러 서명",
      },
    };
  }
  if (/권한|회수/.test(q)) {
    return {
      mode,
      seconds,
      text: "어제 연결한 사이트에 USDT를 무제한으로 꺼내 갈 수 있는 권한이 열려 있어요. 쓰지 않는 권한은 닫아두는 게 안전해요.",
      approval: {
        title: "토큰 권한 회수",
        rows: [
          ["토큰", "USDT"],
          ["열려 있는 권한", "무제한"],
          ["받은 곳", "처음 보는 컨트랙트 (0x7c…e19b)"],
          ["수수료", "약 $0.02"],
        ],
        reason: "이 컨트랙트는 만든 지 3일 됐고, 검증된 코드가 아니에요.",
        status: "pending",
        done: "권한을 닫았어요. 이제 이 사이트는 USDT를 꺼내 갈 수 없어요.",
        cta: "길게 눌러 회수",
      },
    };
  }
  if (/증거금.*넣|절반/.test(q)) {
    const half = /절반/.test(q);
    return {
      mode,
      seconds,
      text: half
        ? "ETH 롱 절반을 시장가로 정리할게요. 승인 전에는 주문이 나가지 않아요."
        : "증거금 200 USDC를 넣으면 청산가가 2,863달러에서 2,690달러로 내려가요. 승인 전에는 아무것도 옮기지 않아요.",
      approval: half
        ? {
            title: "포지션 정리 승인",
            rows: [
              ["포지션", "ETH 롱 10배"],
              ["정리할 양", "절반 (0.8 ETH)"],
              ["예상 손익", "-54 USDC"],
              ["주문 방식", "시장가"],
            ],
            reason: "정리 주문은 손실 직후 멈춤 규칙이 걸려 있어도 허용돼요.",
            status: "pending",
            done: "절반을 정리했어요. 남은 포지션의 청산가는 2,540달러예요.",
            cta: "길게 눌러 정리",
          }
        : {
            title: "증거금 추가 승인",
            rows: [
              ["포지션", "ETH 롱 10배"],
              ["추가 금액", "200 USDC"],
              ["새 청산가", "2,690달러 (지금보다 -14%)"],
              ["오늘 한도", "남은 금액 300 / 500 USDC"],
            ],
            reason: "한도 안이고, 이미 열려 있는 내 포지션이라 받는 곳 위험은 없어요.",
            status: "pending",
            done: "증거금 200 USDC를 넣었어요. 청산가가 2,690달러로 내려갔어요.",
            cta: "길게 눌러 승인",
          },
    };
  }
  if (/청산|증거금|펀딩/.test(q)) {
    return {
      mode,
      seconds,
      text: "ETH 롱 포지션 상태예요.\n\n## 지금 상황\n- 진입가 3,180달러, 지금 3,112달러\n- 청산가 2,863달러, 지금보다 8% 아래\n- 레버리지 10배, 펀딩비로 8시간마다 0.03%씩 나가요\n\n## 할 수 있는 것\n-> 증거금 200 USDC 넣어서 청산가 낮춰줘\n-> 절반만 정리해줘\n-> 손실 나면 30분 동안 주문 막는 규칙 걸어줘",
    };
  }
  if (/보내|송금|결제|구매|사줘|매수|매도/.test(q)) {
    return {
      mode,
      seconds,
      text: "이건 되돌릴 수 없는 일이라 바로 실행하지 않았어요.\n\n아래 내용 확인하고 승인해 주시면 그때 보낼게요. 승인하지 않으면 아무 일도 일어나지 않아요.",
      approval: {
        title: "송금 승인 요청",
        rows: [
          ["받는 사람", "지민 (0x8f…3a21)"],
          ["금액", "50 USDC"],
          ["네트워크", "BNB Chain · 수수료 약 $0.03"],
          ["오늘 한도", "남은 금액 450 / 500 USDC"],
        ],
        reason: "처음 보내는 주소가 아니고, 한도 안이라 위험 신호는 없어요.",
        status: "pending",
        done: "지문으로 승인했어요. 50 USDC를 보냈어요.",
      },
    };
  }
  if (/일정|경제|오늘밤|발표|cpi|fomc/i.test(q)) {
    return {
      mode,
      seconds,
      text: "오늘 밤 챙겨볼 발표는 세 개예요. 별이 많을수록 시장이 크게 움직일 수 있어요.\n\n가장 중요한 건 10시 30분 물가 발표예요. 발표 10분 전에 한 번 더 알려드릴까요?",
      calendar,
    };
  }
  if (/습관|성향|분석|매매/.test(q)) {
    return {
      mode,
      seconds,
      text: "최근 30일 거래 42건을 봤어요.\n\n## 잘하고 있는 점\n- 손절을 정해두고 지킨 비율이 81%예요.\n- 평일 낮 거래의 승률이 64%로 높아요.\n\n## 고치면 좋은 점\n- 손실 직후 30분 안에 다시 들어간 거래가 9건이고, 그중 7건이 손실이었어요.\n- 새벽 1시 이후 거래는 승률이 29%예요.\n\n손실 직후에는 주문이 막히도록 규칙을 걸어둘까요?\n\n-> 손실 나면 30분 동안 주문 막는 규칙 걸어줘",
    };
  }
  if (/금리|설명|뭐야|뭔지/.test(q)) {
    return {
      mode,
      seconds,
      text: "금리 인하는 돈을 빌리는 값이 싸진다는 뜻이에요.\n\n## 왜 시장이 좋아할까\n- 대출 이자가 줄어서 기업과 사람들이 돈을 더 쓰기 쉬워져요.\n- 예금 이자가 낮아지니, 돈이 주식이나 코인 같은 곳으로 옮겨가기도 해요.\n\n## 조심할 점\n- 경기가 나빠서 내리는 경우라면 오히려 시장이 떨어질 수도 있어요.\n\n다음 금리 발표는 12월 17일 새벽 4시예요. 30분 전에 알림 드릴게요.",
    };
  }
  return {
    mode,
    seconds,
    text: "알겠어요. 조금 더 자세히 말해주시면 정확하게 도와드릴게요.\n\n예를 들면 이런 걸 할 수 있어요.\n-> 오늘 경제 일정 쉽게 알려줘\n-> 내 매매 기록에서 반복되는 실수 찾아줘\n-> 손실 나면 30분 동안 주문 막는 규칙 걸어줘",
  };
}

export const companionLines = [
  "응, 듣고 있어.",
  "그건 쉽게 말하면 돈을 빌리는 값이 내려간다는 거야.",
  "오늘 밤 10시 반에 물가 발표가 있어. 같이 볼까?",
  "좋은 질문이야. 하나씩 보자.",
];
