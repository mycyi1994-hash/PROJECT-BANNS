/**
 * User-facing strings produced by the kernel (bann titles, reasons, warnings).
 * Model-facing text (tool results, BLOCKED notices) stays in English.
 */
export type Lang = "en" | "ko";

const M = {
  // provenance origins
  originCalendar: { en: "your calendar", ko: "내 캘린더" },
  originWeb: { en: "web listing: {name}", ko: "웹 리스팅: {name}" },
  originEmail: { en: "email from {addr}", ko: "{addr}에서 온 메일" },
  originAgent: { en: "{name}'s agent (signed)", ko: "{name}의 에이전트 (서명됨)" },
  originAllowances: { en: "your vault's allowance registry", ko: "내 볼트의 출금 권한 목록" },
  // bann lifecycle
  bannWaiting: { en: "Waiting for your approval", ko: "승인을 기다리는 중" },
  bannObjected: { en: "You objected", ko: "반대함" },
  bannExpired: { en: "Bann expired", ko: "공고 만료" },
  // read summaries
  sumEvents: { en: "{n} event(s) on {day}", ko: "{day} 일정 {n}개" },
  sumPlaces: { en: "{n} places found", ko: "장소 {n}곳 검색" },
  sumEmails: { en: "{n} emails", ko: "메일 {n}통" },
  sumSubs: { en: "{n} active subscriptions", ko: "활성 구독 {n}개" },
  // share
  shareTitle: { en: "Share free/busy with {names}", ko: "{names}에게 빈 시간 공유" },
  shareSummary: { en: "Ask {names}'s agents for availability on {day} {from}–{to}.", ko: "{names}의 에이전트에게 {day} {from}–{to} 빈 시간을 물어봐요." },
  commonWindow: { en: "Common window: {w}", ko: "모두 가능한 시간: {w}" },
  none: { en: "none", ko: "없음" },
  a2aAsk: { en: "Asked {name}'s agent for free/busy on {day} {from}–{to}", ko: "{name}의 에이전트에게 {day} {from}–{to} 빈 시간 문의" },
  a2aFree: { en: "{name}'s agent: free {w} (signed, free/busy only)", ko: "{name}의 에이전트: {w} 가능 (서명됨, 빈 시간만 공개)" },
  // booking
  bookTitle: { en: "Book {place}, Fri {time} for {n}", ko: "{place} 예약 · 금 {time} · {n}명" },
  bookSummary: {
    en: "Reserve {place} ({area}) on Friday at {time} for {n} and pay a {deposit} USDT deposit, refundable up to 24h before.",
    ko: "{place}({area}) 금요일 {time} {n}명 예약, 보증금 {deposit} USDT 결제 (24시간 전까지 환불 가능).",
  },
  bookDone: { en: "Booked {place} Fri {time} · deposit {deposit} USDT ({lane})", ko: "{place} 금 {time} 예약 완료 · 보증금 {deposit} USDT ({lane})" },
  laneAutonomous: { en: "autonomous lane", ko: "자율 레인" },
  laneMandate: { en: "signed bann", ko: "서명된 공고" },
  // pay
  payTitle: { en: "Pay {amount} USDT to {name}", ko: "{name}에게 {amount} USDT 송금" },
  paySummary: { en: "Send {amount} USDT to {name} ({addr}). Memo: {memo}", ko: "{name}({addr})에게 {amount} USDT 송금. 메모: {memo}" },
  payDone: { en: "Paid {amount} USDT to {name} ({lane})", ko: "{name}에게 {amount} USDT 송금 완료 ({lane})" },
  // split
  splitTitle: { en: "Ask {names} to split {total} USDT", ko: "{names}에게 {total} USDT 정산 요청" },
  splitSummary: { en: "Send a signed split request to {names}'s agents for {share} USDT each.", ko: "{names}의 에이전트에게 1인당 {share} USDT 서명된 정산 요청을 보내요." },
  splitDone: { en: "Split settled: {n} replies", ko: "정산 완료: {n}명 응답" },
  a2aSplitOut: { en: "Split request → {name}: {amount} USDT", ko: "정산 요청 → {name}: {amount} USDT" },
  a2aSplitIn: { en: "{name}: paid {amount} USDT · {note}", ko: "{name}: {amount} USDT 지급 · {note}" },
  friendAuto: { en: "{name}'s agent paid from its pocket-money lane (≤ {limit} USDT).", ko: "{name}의 에이전트가 용돈 레인(≤ {limit} USDT)에서 바로 지급했어요." },
  friendApproved: { en: "{name} approved a bann on their own phone.", ko: "{name}이(가) 자기 폰에서 공고를 승인했어요." },
  // message
  msgTitle: { en: "Message {to}", ko: "{to}에게 메시지" },
  msgDone: { en: "Sent to {to}", ko: "{to}에게 전송" },
  // subscriptions
  cancelTitle: { en: "Cancel {name}", ko: "{name} 해지" },
  cancelSummary: { en: "Revoke the {monthly} USDT/month allowance.", ko: "월 {monthly} USDT 출금 권한 회수." },
  cancelDone: { en: "Cancelled {name} (saves {monthly} USDT/mo)", ko: "{name} 해지 (월 {monthly} USDT 절약)" },
  // memory
  rememberTitle: { en: "Remember", ko: "기억하기" },
  rememberDone: { en: "Saved to encrypted memory ({n} chars of ciphertext)", ko: "암호화된 기억에 저장 (암호문 {n}자)" },
  // policy reasons
  rRead: { en: "Read-only. Output is labelled with its source.", ko: "읽기 전용. 결과에 출처를 표시해요." },
  rRemember: { en: "Stored in your encrypted memory. Only your devices hold the key.", ko: "암호화된 기억에 저장. 키는 내 기기에만 있어요." },
  rReduce: { en: "Only reduces your exposure (cancel or revoke), so no bann is needed.", ko: "위험을 줄이기만 하는 행동(해지·회수)이라 공고가 필요 없어요." },
  rShareRefused: { en: "Asks to share fields your disclosure policy keeps private: {f}.", ko: "공개 정책상 비공개인 항목을 공유하려 해요: {f}." },
  rShareOk: { en: "Shares only fields your disclosure policy allows, with a known contact's agent.", ko: "아는 연락처의 에이전트에게 정책상 허용된 항목만 공유해요." },
  rShareStranger: { en: "Sharing data with someone outside your trusted contacts.", ko: "신뢰 연락처 밖의 상대에게 데이터를 공유해요." },
  rCommGuarded: { en: "Guarded mode: every message in your name needs your approval.", ko: "신중 모드: 내 이름으로 보내는 모든 메시지는 승인이 필요해요." },
  rCommOk: { en: "Message to a known contact; content hash is logged.", ko: "아는 연락처에게 보내는 메시지. 내용 해시가 기록돼요." },
  rCommCheck: { en: "Message needs a check.", ko: "메시지 확인이 필요해요." },
  rCommNew: { en: "First message to a new recipient in your name.", ko: "새 수신자에게 내 이름으로 처음 보내는 메시지예요." },
  rCommitAuto: { en: "Autopilot: booking with a verified merchant.", ko: "자동 모드: 인증 가맹점 예약." },
  rCommit: { en: "Commits you to a booking.", ko: "예약 약정이 생겨요." },
  rPayLane: {
    en: "Inside your autonomous lane: allowlisted merchant, under the per-payment and daily limits enforced on-chain.",
    ko: "자율 레인 안: 허용 가맹점이고, 온체인에서 강제되는 건당·일일 한도 이내예요.",
  },
  rPayGuarded: { en: "Guarded mode: every payment needs your approval.", ko: "신중 모드: 모든 결제에 승인이 필요해요." },
  rPayOutside: { en: "Outside the autonomous lane (amount, merchant allowlist or daily budget).", ko: "자율 레인 밖이에요 (금액, 허용 가맹점 또는 일일 예산)." },
  rPayUnverified: { en: "Payee is not a verified merchant or a saved contact.", ko: "수취인이 인증 가맹점이나 저장된 연락처가 아니에요." },
  rPayLarge: { en: "Large amount: {amount} USDT.", ko: "큰 금액: {amount} USDT." },
  // taint
  tSuspicious: { en: "“{value}” comes from content flagged as a prompt injection ({origin}).", ko: "“{value}”은(는) 프롬프트 인젝션으로 판정된 콘텐츠({origin})에서 왔어요." },
  tUntrusted: {
    en: "“{value}” appears only in untrusted content ({origin}) and is not a known contact or merchant.",
    ko: "“{value}”은(는) 비신뢰 콘텐츠({origin})에만 있고, 아는 연락처나 가맹점이 아니에요.",
  },
  tAmount: { en: "The amount was taken from {origin}. Check it before approving.", ko: "금액을 {origin}에서 가져왔어요. 승인 전에 확인하세요." },
} as const satisfies Record<string, Record<Lang, string>>;

export type MsgKey = keyof typeof M;

export function msg(lang: Lang, key: MsgKey, vars: Record<string, string | number> = {}): string {
  let s: string = M[key][lang] ?? M[key].en;
  for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

const DAY_KO: Record<string, string> = { Thu: "목", Fri: "금", Sat: "토" };
export function dayName(lang: Lang, day: string): string {
  return lang === "ko" ? (DAY_KO[day] ?? day) : day;
}
