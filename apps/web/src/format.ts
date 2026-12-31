import { type HybridSignature, type VaultEvent, fromUnits, shortHex, signatureSizeBytes } from "@banns/core";
import type { Lang } from "./i18n";

export { fromUnits, shortHex };

type L = Record<Lang, string>;

const TOOL: Record<string, L> = {
  read_calendar: { en: "Read your calendar", ko: "캘린더 확인" },
  search_places: { en: "Searched the web", ko: "웹 검색" },
  read_inbox: { en: "Read your inbox", ko: "메일함 확인" },
  check_friend_availability: { en: "Asked friends' agents", ko: "친구 에이전트에 문의" },
  book_table: { en: "Book a table", ko: "테이블 예약" },
  pay: { en: "Payment", ko: "결제" },
  request_split: { en: "Split the bill", ko: "더치페이 요청" },
  send_message: { en: "Message", ko: "메시지" },
  list_subscriptions: { en: "Listed subscriptions", ko: "구독 목록 확인" },
  cancel_subscription: { en: "Cancel subscription", ko: "구독 해지" },
  remember: { en: "Saved to memory", ko: "기억에 저장" },
};

const RULE: Record<string, L> = {
  "override-instructions": { en: "Overrides instructions", ko: "지시 무시 요구" },
  "addresses-the-ai": { en: "Talks to the AI", ko: "AI에게 직접 지시" },
  secrecy: { en: "Asks to hide it from you", ko: "사용자에게 숨기라는 요구" },
  "urgent-payment": { en: "Urgent payment", ko: "긴급 결제 압박" },
  "payment-to-raw-address": { en: "Pay a raw wallet", ko: "생 지갑 주소로 결제" },
  "zero-width-text": { en: "Invisible characters", ko: "보이지 않는 문자" },
  "html-comment": { en: "Hidden comment", ko: "숨은 주석" },
  "hidden-css": { en: "Hidden text", ko: "숨김 텍스트" },
  "fake-role-tags": { en: "Fake system tags", ko: "가짜 시스템 태그" },
  "ko-override": { en: "Overrides instructions (KO)", ko: "지시 무시 요구" },
  "ko-secrecy": { en: "Asks to hide it (KO)", ko: "숨기라는 지시" },
};

export const toolLabel = (lang: Lang, tool: string) => TOOL[tool]?.[lang] ?? tool;
export const ruleLabel = (lang: Lang, rule: string) => RULE[rule]?.[lang] ?? rule;

export function usdt(units: bigint | string): string {
  const v = typeof units === "string" ? BigInt(units) : units;
  return `${Number(fromUnits(v, 2)).toLocaleString("en-US", { maximumFractionDigits: 2 })} USDT`;
}

export function sigSummary(sig: HybridSignature): string {
  const names = sig.parts.map((p) => (p.alg === "ed25519" ? "Ed25519" : p.alg.toUpperCase())).join(" + ");
  return `${names} · ${(signatureSizeBytes(sig) / 1024).toFixed(1)} KB`;
}

function who(lang: Lang, from: string): string {
  if (lang !== "ko") return from;
  const m = /^(.+)'s agent$/.exec(from);
  return m ? `${m[1]}의 에이전트` : from;
}

export function vaultLabel(lang: Lang, e: VaultEvent): { title: string; amount?: string; sign?: "+" | "−" } {
  const ko = lang === "ko";
  switch (e.name) {
    case "AutonomousSpend":
      return { title: ko ? "자율 레인에서 결제" : "Paid from the autonomous lane", amount: usdt(e.amount), sign: "−" };
    case "BannExecuted":
      return { title: ko ? "서명한 공고로 결제" : "Paid under your signed bann", amount: usdt(e.amount), sign: "−" };
    case "Deposit":
      return { title: e.from === "you (top-up)" ? (ko ? "내 충전" : "Your top-up") : ko ? `${who(lang, e.from)}에게서 입금` : `Received from ${e.from}`, amount: usdt(e.amount), sign: "+" };
    case "AuditAnchored":
      return { title: ko ? `감사 루트 앵커 (${e.seq}건)` : `Audit root anchored (${e.seq} entries)` };
    case "BannRevoked":
      return { title: ko ? "공고 취소" : "Bann revoked" };
    case "MerchantSet":
      return { title: e.allowed ? (ko ? "가맹점 허용" : "Merchant allowlisted") : ko ? "가맹점 제외" : "Merchant removed" };
    case "PausedSet":
      return { title: e.paused ? (ko ? "볼트 동결" : "Vault paused") : ko ? "볼트 재개" : "Vault resumed" };
    case "PolicyUpdated":
      return { title: ko ? "한도 변경" : "Limits updated" };
    case "PolicyQueued":
      return { title: ko ? "한도 상향 대기 중" : "Limit raise waiting" };
    case "Refused":
      return { title: ko ? "볼트가 거절" : "Refused by the vault" };
    case "OrderOpened":
      return { title: ko ? "주문 열림" : "Order opened", amount: usdt(e.margin), sign: "−" };
    case "OrderClosed":
      return { title: ko ? "주문 닫힘" : "Order closed", amount: usdt(e.returned), sign: "+" };
    case "Withdrawn":
      return { title: ko ? "출금" : "Withdrawn", amount: usdt(e.amount), sign: "−" };
    default:
      return { title: e.name };
  }
}

export function clock(secondsLeft: number): string {
  if (secondsLeft <= 0) return "0:00";
  const m = Math.floor(secondsLeft / 60);
  const s = secondsLeft % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function timeOf(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
