export type Approval = {
  title: string;
  rows: [string, string][];
  reason: string;
  status: "pending" | "approved" | "objected";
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
      text: "최근 30일 거래 42건을 봤어요.\n\n## 잘하고 있는 점\n- 손절을 정해두고 지킨 비율이 81%예요.\n- 평일 낮 거래의 승률이 64%로 높아요.\n\n## 고치면 좋은 점\n- 손실 직후 30분 안에 다시 들어간 거래가 9건이고, 그중 7건이 손실이었어요.\n- 새벽 1시 이후 거래는 승률이 29%예요.\n\n손실 직후에는 제가 한 번 멈추고 물어보도록 규칙을 걸어둘까요?",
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
    text: "알겠어요. 조금 더 자세히 말해주시면 정확하게 도와드릴게요.\n\n예를 들면 이런 걸 할 수 있어요.\n- 오늘 경제 일정을 쉬운 말로 정리하기\n- 내 매매 기록에서 반복되는 실수 찾기\n- 송금이나 주문처럼 되돌릴 수 없는 일은 승인을 받고 실행하기",
  };
}

export const companionLines = [
  "응, 듣고 있어.",
  "그건 쉽게 말하면 돈을 빌리는 값이 내려간다는 거야.",
  "오늘 밤 10시 반에 물가 발표가 있어. 같이 볼까?",
  "좋은 질문이야. 하나씩 보자.",
];
