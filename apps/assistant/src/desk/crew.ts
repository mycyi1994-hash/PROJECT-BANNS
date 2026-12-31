import { t } from "../i18n";

export const CREW_KEY = "banns.desk.preferences.v1";
export const tools = [
  "pool",
  "rules",
  "watch",
  "records",
  "vault",
  "overview",
  "today",
  "lab",
  "trade",
  "report",
] as const;
export type Tool = (typeof tools)[number];
export type Person = { name: string; role: string; face: number; job: Tool; prompt: string };
export type Preferences = {
  count: number;
  overrides: Record<number, Partial<Person>>;
  seats?: number[];
  light?: number;
  quiet?: boolean;
};

export function defaults(): Person[] {
  const people: [string, string, string, string, Tool, string, string][] = [
    [
      "루나",
      "Luna",
      "시장 분석",
      "Market analyst",
      "pool",
      "BNB 현물 풀의 가격과 실제 체결가가 달라지는 이유를 검토해 줘.",
      "Explain why a BNB pool's spot price and an actual fill can differ.",
    ],
    [
      "레오",
      "Leo",
      "리스크 관리",
      "Risk manager",
      "rules",
      "내 가설을 반박할 수 있는 증거와 손실 한도를 먼저 물어봐 줘.",
      "Ask for evidence against my thesis and my loss limit first.",
    ],
    [
      "민트",
      "Mint",
      "야간 감시",
      "Night watch",
      "watch",
      "야간에 확인할 청산 거리와 알림 조건을 점검해 줘.",
      "Help define a liquidation distance and an overnight alert condition.",
    ],
    [
      "노아",
      "Noah",
      "온체인 검증",
      "On-chain analyst",
      "vault",
      "BSC 영수증에서 확인할 수 있는 사실과 확인할 수 없는 권한을 구별해 줘.",
      "Separate what a BSC receipt proves from the permissions it cannot establish.",
    ],
    [
      "로지",
      "Rosie",
      "매매 복기",
      "Decision review",
      "records",
      "내 판단 과정과 이후 결과를 나눠서 복기해 줘.",
      "Review the reasoning independently of the outcome.",
    ],
    [
      "에반",
      "Evan",
      "데스크 운영",
      "Desk lead",
      "overview",
      "오늘 확인해야 할 판단을 우선순위로 정리해 줘.",
      "Prioritize my open decisions.",
    ],
    [
      "제이",
      "Jay",
      "일정 관리",
      "Briefing",
      "today",
      "거래 전에 확인할 일정과 불확실성을 정리해 줘.",
      "List events and uncertainties to check before a trade.",
    ],
    [
      "지아",
      "Jia",
      "보안 점검",
      "Security",
      "lab",
      "주소와 승인 권한을 점검하는 절차를 설명해 줘.",
      "Walk me through checking addresses and approvals.",
    ],
    [
      "테오",
      "Theo",
      "모의 거래",
      "Testnet",
      "trade",
      "테스트넷에서 포지션 크기를 정할 때 주의할 점을 알려줘.",
      "Explain what to check when sizing a testnet position.",
    ],
    [
      "샘",
      "Sam",
      "주간 보고",
      "Weekly review",
      "report",
      "이번 주 반복된 의사결정 기준을 함께 검토해 줘.",
      "Review recurring decision criteria this week.",
    ],
  ];
  return people.map(([ko, en, r, s, job, p, q], face) => ({
    name: t(ko, en),
    role: t(r, s),
    face,
    job,
    prompt: t(p, q),
  }));
}

export function loadCrew(local: boolean): Preferences {
  const fresh = { count: 5, overrides: {} };
  if (!local) return fresh;
  try {
    const data = JSON.parse(localStorage.getItem(CREW_KEY) || "null");
    if (!data || !Number.isInteger(data.count) || data.count < 1 || data.count > 10) return fresh;
    const overrides: Preferences["overrides"] = {};
    for (let i = 0; i < 10; i++) {
      const p = data.overrides?.[i];
      if (!p) continue;
      if (
        typeof p.name === "string" &&
        typeof p.role === "string" &&
        typeof p.prompt === "string" &&
        tools.includes(p.job) &&
        Number.isInteger(p.face) &&
        p.face >= 0 &&
        p.face < 10
      )
        overrides[i] = {
          name: p.name.slice(0, 20),
          role: p.role.slice(0, 30),
          prompt: p.prompt.slice(0, 300),
          face: p.face,
          job: p.job,
        };
    }
    const seats = data.seats;
    const valid =
      Array.isArray(seats) &&
      seats.length === 10 &&
      new Set(seats).size === 10 &&
      seats.every((n) => Number.isInteger(n) && n >= 0 && n < 10);
    return {
      count: data.count,
      overrides,
      seats: valid ? seats : undefined,
      light: [0, 1, 2].includes(data.light) ? data.light : 0,
      quiet: data.quiet === true,
    };
  } catch {
    return fresh;
  }
}

export const labels = (): Record<Tool, string> => ({
  pool: t("BNB 유동성", "BNB liquidity"),
  rules: t("내 규칙", "My rules"),
  watch: t("야간 감시", "Night watch"),
  records: t("내 기록", "Records"),
  vault: t("금고 검증", "Vault proof"),
  overview: t("에이전트", "Agent"),
  today: t("오늘 일정", "Today"),
  lab: t("방어 테스트", "Attack lab"),
  trade: t("모의 거래", "Testnet trading"),
  report: t("주간 리포트", "Weekly report"),
});
