import type { Bi, Text } from "./i18n";
import type { LogoId } from "./logos";

/* ------------------------------------------------------------------ *
 * Domain model. Everything the screens show comes from these shapes,  *
 * so a real backend only has to return the same shapes (see api.ts).  *
 * ------------------------------------------------------------------ */

export type TokenId = "USDC" | "USDT" | "BTC" | "ETH" | "BNB" | "SOL";

export type Quote = { price: number; change: number; points: number[] };
export type Market = Record<TokenId, Quote>;

export type Holding = { token: TokenId; amount: number; venue: LogoId };

export type Position = {
  id: string;
  symbol: TokenId;
  side: "long" | "short";
  leverage: number;
  size: number;
  entry: number;
  margin: number;
  venue: LogoId;
  /** Funding paid every 8 hours, as a fraction of notional. */
  funding: number;
};

export type RuleKind = "daily-limit" | "withdraw-lock" | "new-address" | "cooldown" | "night" | "leverage" | "loss-limit" | "allowlist";

export type Rule = {
  id: string;
  kind: RuleKind;
  title: Text;
  desc: Text;
  /** Minutes, USDC, multiplier or hour, depending on kind. */
  value?: number;
  status: "active" | "unlocking";
  createdAt: number;
  /** When a requested removal takes effect (24 h timelock). */
  unlockAt?: number;
  blocked: number;
  tx: string;
  /** Built-in rules cannot be removed. */
  builtin?: boolean;
};

export type ActivityKind = "approved" | "blocked" | "rule" | "connect" | "alert" | "freeze";

export type Activity = {
  id: string;
  seq: number;
  at: number;
  kind: ActivityKind;
  title: Text;
  detail: Text;
  amount?: string;
  /** Contract error for blocked entries, e.g. OverDailyLimit. */
  code?: string;
  hash: string;
};

export type Vault = {
  address: string;
  dailyLimit: number;
  usedToday: number;
  paused: boolean;
  /** New orders are refused until this time (set by the cooldown rule). */
  cooldownUntil?: number;
  /** A higher daily limit waits out a timelock. Lowering it is instant. */
  pendingLimit?: { value: number; at: number };
};

export type Contact = { name: Bi; address: string; trusted: boolean };

export type Receipt = { hash: string; block: number; fee: string; at: number };

/** What happens to the world when an approval is signed. */
export type Effect =
  | { kind: "send"; amount: number; token: TokenId; to: string }
  | { kind: "swap"; from: TokenId; to: TokenId; amountIn: number; amountOut: number }
  | { kind: "margin"; positionId: string; amount: number }
  | { kind: "close"; positionId: string; fraction: number }
  | { kind: "rule"; rule: Omit<Rule, "id" | "createdAt" | "blocked" | "tx" | "status"> }
  | { kind: "revoke"; token: TokenId; spender: string }
  /** Emergency stop: pauses or resumes both lanes of the vault. */
  | { kind: "freeze"; on: boolean }
  | { kind: "none" };

export type Approval = {
  title: Text;
  rows: [Text, Text][];
  reason: Text;
  /** Checks the vault runs before it lets this through. */
  checks?: Text[];
  /** Shown in orange above the rows when something deserves a second look. */
  warning?: Text;
  status: "pending" | "approved" | "objected";
  done: Text;
  cta?: Text;
  effect: Effect;
  receipt?: Receipt;
  /** A signed approval is only valid for a short window, like the bann's `validUntil`. */
  expiresAt?: number;
};

/** How long an approval request stays open. */
export const APPROVAL_WINDOW = 10 * 60_000;

export type Blocked = {
  title: Text;
  /** The rule that stopped it, in plain words. */
  rule: Text;
  rows: [Text, Text][];
  /** Solidity custom error the vault reverted with. */
  code: string;
  note: Text;
  /** When a cooldown ends, so the card can count down. */
  until?: number;
};

export type CalendarItem = { time: string; title: Text; note: Text; level: 1 | 2 | 3 };

export type Card =
  | { type: "calendar"; items: CalendarItem[] }
  | { type: "approval"; approval: Approval }
  | { type: "blocked"; blocked: Blocked }
  | { type: "quote"; token: TokenId }
  | { type: "position"; positionId: string }
  | { type: "portfolio" }
  | { type: "link"; to: LinkTarget; title: Text; sub?: Text }
  /** A market move to play with: percent change, for one coin or all of them. */
  | { type: "whatif"; move: number; scope: "all" | TokenId };

/** Screens an answer can point to. */
export type LinkTarget = "portfolio" | "rules" | "lab" | "activity" | "tasks" | "settings" | "today" | "connect" | "journal" | "report" | "inbox" | "checkup";

export type Msg = {
  id: string;
  role: "user" | "assistant";
  text: string;
  mode?: "fast" | "expert";
  seconds?: number;
  voice?: boolean;
  cards?: Card[];
};

export type Conversation = {
  id: string;
  title: Text;
  at: number;
  pinned?: boolean;
  voice?: boolean;
  messages: Msg[];
};

export type Task = { id: string; title: Text; schedule: Text; next: Text; on: boolean; kind: "time" | "price" | "event" };

export type Venue = {
  id: LogoId;
  name: Text;
  kind: "cex" | "wallet" | "dex";
  note: Text;
  connected?: { access: "read" | "trade"; detail: string; at: number };
};

/* ---------------------------- helpers ---------------------------- */

let n = 0;
export const uid = () => `${Date.now().toString(36)}-${(n++).toString(36)}`;

const HEX = "0123456789abcdef";
export function hex(len: number) {
  let s = "";
  for (let i = 0; i < len; i++) s += HEX[Math.floor(Math.random() * 16)];
  return s;
}
export const txHash = () => `0x${hex(64)}`;
export const short = (h: string, head = 6, tail = 4) => (h.length <= head + tail + 1 ? h : `${h.slice(0, head)}…${h.slice(-tail)}`);

export const liqPrice = (p: Position) =>
  p.side === "long" ? p.entry - (p.margin / p.size) * 0.997 : p.entry + (p.margin / p.size) * 0.997;
export const pnl = (p: Position, mark: number) => (p.side === "long" ? 1 : -1) * (mark - p.entry) * p.size;
/** Distance from the mark price to liquidation, as a positive percentage. */
export const liqDistance = (p: Position, mark: number) => Math.abs((mark - liqPrice(p)) / mark) * 100;

export const TOKENS: Record<TokenId, { name: Bi; stable?: boolean }> = {
  USDC: { name: ["USD 코인", "USD Coin"], stable: true },
  USDT: { name: ["테더", "Tether"], stable: true },
  BTC: { name: ["비트코인", "Bitcoin"] },
  ETH: { name: ["이더리움", "Ethereum"] },
  BNB: { name: ["비앤비", "BNB"] },
  SOL: { name: ["솔라나", "Solana"] },
};

/* ----------------------------- seeds ----------------------------- */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function walk(seed: number, len: number, drift: number) {
  const out: number[] = [];
  let v = 50;
  let s = seed;
  for (let i = 0; i < len; i++) {
    s = (s * 9301 + 49297) % 233280;
    v += (s / 233280 - 0.5) * 9 + drift;
    out.push(v);
  }
  return out;
}

export const seedMarket = (): Market => ({
  USDC: { price: 1, change: 0, points: Array(32).fill(50) },
  USDT: { price: 1, change: 0, points: Array(32).fill(50) },
  BTC: { price: 87420, change: 2.4, points: walk(7, 32, 0.9) },
  ETH: { price: 3112, change: -1.1, points: walk(21, 32, -0.5) },
  BNB: { price: 692.4, change: 1.6, points: walk(3, 32, 0.6) },
  SOL: { price: 148.2, change: -0.4, points: walk(11, 32, -0.1) },
});

export const seedHoldings = (): Holding[] => [
  { token: "USDC", amount: 2900, venue: "binance" },
  { token: "BTC", amount: 0.052, venue: "binance" },
  { token: "ETH", amount: 0.62, venue: "binance" },
  { token: "USDC", amount: 1310, venue: "metamask" },
  { token: "BNB", amount: 1.9, venue: "metamask" },
  { token: "USDT", amount: 240, venue: "metamask" },
];

export const seedPositions = (): Position[] => [
  { id: "p-eth", symbol: "ETH", side: "long", leverage: 10, size: 1.6, entry: 3180, margin: 508.8, venue: "binance", funding: 0.0003 },
];

export const VAULT_ADDRESS = "0x8A2f61d0C3bE94a7F15b2e0D7c9A46E1b3F0C41d";

export const seedVault = (dailyLimit: number): Vault => ({ address: VAULT_ADDRESS, dailyLimit, usedToday: 50, paused: false });

export const seedRules = (dailyLimit: number, now = Date.now()): Rule[] => [
  {
    id: "r-limit",
    kind: "daily-limit",
    title: ["하루 한도", "Daily limit"],
    desc: ["하루에 이 금액을 넘는 송금은 승인해도 막혀요. 내 계정 안에서 움직이는 스왑과 증거금은 세지 않아요.", "Transfers above this amount per day are refused, even if approved. Swaps and margin inside your own accounts do not count."],
    value: dailyLimit,
    status: "active",
    createdAt: now - 12 * DAY,
    blocked: 1,
    tx: `0x${"4be1".padEnd(64, "a93c07d2")}`,
  },
  {
    id: "r-new",
    kind: "new-address",
    title: ["처음 보는 주소는 항상 확인", "Always confirm new addresses"],
    desc: ["한 번도 보낸 적 없는 주소는 한도 안이어도 따로 승인받아요.", "An address you have never paid needs its own approval, even inside the limit."],
    status: "active",
    createdAt: now - 12 * DAY,
    blocked: 2,
    tx: `0x${"91c7".padEnd(64, "5e2b88f0")}`,
  },
  {
    id: "r-withdraw",
    kind: "withdraw-lock",
    title: ["출금 잠금", "Withdrawals locked"],
    desc: ["거래소 출금 권한은 받지 않아요. AI는 돈을 밖으로 보낼 수 없어요.", "Banns never holds exchange withdrawal rights. The AI cannot move money out."],
    status: "active",
    createdAt: now - 12 * DAY,
    blocked: 0,
    tx: `0x${"d03a".padEnd(64, "17c4e96b")}`,
    builtin: true,
  },
];

export const seedActivity = (now = Date.now()): Activity[] => {
  const rows: Omit<Activity, "id" | "seq" | "hash">[] = [
    {
      at: now - 3 * HOUR,
      kind: "approved",
      title: ["지민에게 50 USDC 보냄", "Sent 50 USDC to Jimin"],
      detail: ["길게 눌러 승인 · BNB Chain", "Approved by hold · BNB Chain"],
      amount: "-50 USDC",
    },
    {
      at: now - 19 * HOUR,
      kind: "blocked",
      title: ["처음 보는 주소로 송금 시도", "Transfer to an unknown address"],
      detail: ["메일 속 주소였어요. 직접 요청한 적이 없어서 막았어요.", "The address came from an email, not from you, so it was refused."],
      amount: "300 USDC",
      code: "PayeeNotAllowed",
    },
    {
      at: now - 1 * DAY - 2 * HOUR,
      kind: "connect",
      title: ["Binance 연결", "Binance connected"],
      detail: ["읽기 전용 · 출금 권한 꺼짐 확인", "Read-only · withdrawals confirmed off"],
    },
    {
      at: now - 2 * DAY,
      kind: "approved",
      title: ["BNB 0.4 → 276 USDC 스왑", "Swapped 0.4 BNB → 276 USDC"],
      detail: ["PancakeSwap · 슬리피지 0.1%", "PancakeSwap · 0.1% slippage"],
      amount: "+276 USDC",
    },
    {
      at: now - 4 * DAY,
      kind: "blocked",
      title: ["하루 한도 초과", "Daily limit exceeded"],
      detail: ["오늘 보낸 금액 480 + 요청 120 USDC", "480 sent today + 120 USDC requested"],
      amount: "120 USDC",
      code: "OverDailyLimit",
    },
    {
      at: now - 6 * DAY,
      kind: "blocked",
      title: ["서명 뒤 받는 사람이 바뀜", "Payee changed after signing"],
      detail: ["승인한 내용과 실행 내용이 달라서 금고가 거절했어요.", "What ran did not match what you approved, so the vault refused it."],
      amount: "80 USDC",
      code: "BadSignature",
    },
    {
      at: now - 12 * DAY,
      kind: "rule",
      title: ["규칙 3개 서명", "Signed 3 rules"],
      detail: ["하루 한도 · 새 주소 확인 · 출금 잠금", "Daily limit · new addresses · withdrawals locked"],
    },
    {
      at: now - 12 * DAY - 5 * MIN,
      kind: "connect",
      title: ["금고 만들기", "Vault created"],
      detail: ["BNB Chain · 소유자는 내 기기 키", "BNB Chain · owned by your device key"],
    },
  ];
  return rows.map((r, i) => ({ ...r, id: `a-${i}`, seq: rows.length - i, hash: `0x${hex(64)}` }));
};

export const contacts: Contact[] = [
  { name: ["지민", "Jimin"], address: "0x8f3C2a71B09dE5a64c1F7b20D93e5A8c41bE3a21", trusted: true },
  { name: ["엄마", "Mom"], address: "0x21A9c04E7d5b3F86a0C1e9D472B8f6053cD17e90", trusted: true },
  { name: ["민수", "Minsu"], address: "0x5dE071c8A4b29F3e6C0a7B15d8E24f9A630bC7f4", trusted: true },
];

export const seedTasks = (): Task[] => [
  { id: "t1", title: ["아침 경제 일정 브리핑", "Morning macro briefing"], schedule: ["평일 오전 8:00", "Weekdays 8:00 AM"], next: ["내일 오전 8:00", "Tomorrow 8:00 AM"], on: true, kind: "time" },
  { id: "t2", title: ["FOMC 발표 30분 전 알림", "Heads-up 30 min before FOMC"], schedule: ["12월 17일 오전 3:30", "Dec 17, 3:30 AM"], next: ["6일 후", "In 6 days"], on: true, kind: "event" },
  { id: "t3", title: ["주간 매매 성향 리포트", "Weekly trading habits report"], schedule: ["매주 일요일 오후 9:00", "Sundays 9:00 PM"], next: ["일요일 오후 9:00", "Sunday 9:00 PM"], on: true, kind: "time" },
  { id: "t4", title: ["BTC 9만 달러 돌파 시 알림", "Alert when BTC crosses $90,000"], schedule: ["조건 충족 시", "When the condition is met"], next: ["대기 중", "Waiting"], on: false, kind: "price" },
  { id: "t5", title: ["청산가 5% 이내 접근 시 알림", "Alert within 5% of liquidation"], schedule: ["포지션이 있는 동안", "While a position is open"], next: ["감시 중", "Watching"], on: true, kind: "price" },
];

export const seedVenues = (now = Date.now()): Venue[] => [
  { id: "binance", name: "Binance", kind: "cex", note: ["현물 · 선물", "Spot · Futures"], connected: { access: "read", detail: "", at: now - 2 * MIN } },
  { id: "metamask", name: "MetaMask", kind: "wallet", note: "BNB Chain", connected: { access: "trade", detail: "0x3f…9a2c", at: now - 20_000 } },
  { id: "bybit", name: "Bybit", kind: "cex", note: ["현물 · 선물", "Spot · Futures"] },
  { id: "okx", name: "OKX", kind: "cex", note: ["현물 · 선물", "Spot · Futures"] },
  { id: "upbit", name: ["업비트", "Upbit"], kind: "cex", note: ["원화 현물", "KRW spot"] },
  { id: "bithumb", name: ["빗썸", "Bithumb"], kind: "cex", note: ["원화 현물", "KRW spot"] },
  { id: "pancake", name: "PancakeSwap", kind: "dex", note: ["BNB Chain 스왑", "Swaps on BNB Chain"] },
  { id: "hyperliquid", name: "Hyperliquid", kind: "dex", note: ["선물", "Perpetuals"] },
];

export const seedConversations = (now = Date.now()): Conversation[] => [
  { id: "c1", title: ["오늘 밤 CPI 쉽게 설명", "Tonight's CPI in plain words"], at: now - 1 * DAY, pinned: true, messages: [] },
  { id: "c2", title: ["내 매매 습관 분석", "My trading habits"], at: now - 70 * MIN, messages: [] },
  { id: "c3", title: ["ETH 롱 포지션 점검", "Check my ETH long"], at: now - 74 * MIN, voice: true, messages: [] },
  { id: "c4", title: ["BNB 조금 USDC로 바꾸기", "Swap some BNB to USDC"], at: now - 2 * DAY, messages: [] },
  { id: "c5", title: ["금리 인하가 코인에 미치는 영향", "How rate cuts move crypto"], at: now - 8 * DAY, messages: [] },
];

/** What each seeded conversation asks when first opened. */
export const seedPrompts: Record<string, Bi> = {
  c1: ["오늘 밤 중요한 경제 일정 알려줘", "What matters on the calendar tonight?"],
  c2: ["내 최근 매매 습관 분석해줘", "Analyze my recent trading habits"],
  c3: ["ETH 롱 청산 위험 알려줘", "How close is my ETH long to liquidation?"],
  c4: ["BNB 0.5개 USDC로 바꿔줘", "Swap 0.5 BNB to USDC"],
  c5: ["금리 인하가 뭔지 쉽게 설명해줘", "Explain rate cuts simply"],
};

export type Companion = { id: string; name: Bi; role: Bi; color: string; bg: [string, string]; greeting: Bi };

export const companions: Companion[] = [
  {
    id: "bibi",
    name: ["비비", "Bibi"],
    role: ["투자 선생님 · 쉽게 설명해요", "Teacher · keeps it simple"],
    color: "#f3ba2f",
    bg: ["#fff1c2", "#fffdf6"],
    greeting: ["안녕! 오늘은 뭐가 궁금해?", "Hi! What are you curious about today?"],
  },
  {
    id: "dodo",
    name: ["도도", "Dodo"],
    role: ["일정 비서 · 먼저 알려줘요", "Planner · tells you first"],
    color: "#ffd66b",
    bg: ["#ffeedd", "#fffaf4"],
    greeting: ["오늘 일정 세 개 있어요. 들어볼래요?", "Three things on the calendar today. Want to hear them?"],
  },
  {
    id: "kai",
    name: ["카이", "Kai"],
    role: ["리스크 매니저 · 냉정하게 말해요", "Risk manager · says it straight"],
    color: "#d5d8de",
    bg: ["#eceef2", "#fafafb"],
    greeting: ["포지션부터 봅시다.", "Let's start with your positions."],
  },
];

export const companionLines: Bi[] = [
  ["응, 듣고 있어.", "Yes, I'm listening."],
  ["그건 쉽게 말하면 돈을 빌리는 값이 내려간다는 거야.", "Put simply, borrowing money gets cheaper."],
  ["오늘 밤 10시 반에 물가 발표가 있어. 같이 볼까?", "Inflation numbers land at 10:30 tonight. Watch together?"],
  ["좋은 질문이야. 하나씩 보자.", "Good question. Let's take it one step at a time."],
];

export const MINUTE = MIN;
export const HOUR_MS = HOUR;
export const DAY_MS = DAY;
