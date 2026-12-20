/**
 * The number rule: every number in a reply must come from this turn's tool results, the user's own
 * words or saved memories. A number the model made up, or worked out itself, fails the check and the
 * reply is rewritten. Only small counts are exempt, never percentages, leverage, quantities or money.
 */
import type { Position } from "./tools";

const strip = (text: string) =>
  text.replace(/−/g, "-")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/0x[0-9a-fA-F]+/g, " ")
    .replace(/\b(?:claude|gpt)-[\w.-]+/gi, " ");

export function numbers(text: string): number[] {
  return (strip(text).match(/[+-]?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/g) ?? [])
    .map((n) => Number(n.replace(/,/g, "")))
    .filter(Number.isFinite);
}

const decimals = (n: number) => (String(n).split(".")[1] ?? "").length;

/** Does `said` faithfully state `source`, allowing only rounding to the precision it was said at? */
function states(said: number, source: number) {
  if (said === source) return true;
  const d = decimals(said);
  if (Math.abs(Number(source.toFixed(d)) - said) < 1e-9) return true;
  // "97,500" for 97,512.3 rounds to hundreds; allow rounding by up to 0.1% of the value.
  return source !== 0 && Number.isInteger(said) && Math.abs(said - source) / Math.abs(source) <= 0.001;
}

/** Numbers in `reply` that no source supports. Empty means the reply passes. */
export function unsupported(reply: string, sources: string[]): number[] {
  const known = sources.flatMap(numbers);
  const claims = strip(reply).replace(/(?<![\d.,+-])(?:10|[0-9])(?=\s*(?:개|건|번|가지|명|items?\b|steps?\b|times?\b))/gi, "");
  return [...new Set(numbers(claims))].filter(n => !known.some(k => states(n, k)));
}

type Reading = Extract<Position, { status: "ok" }>;
export const POSITION = "[[position]]";

/** Only the server supplies the labels, units and ordering of the position block. */
export function positionBlock(p: Reading, lang: "ko" | "en") {
  const ko = lang === "ko";
  const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 12 });
  const price = (n: number) => fmt(n) + " USDT";
  return [
    [p.symbol, p.side, p.time].filter(Boolean).join(" · "),
    (ko ? "예상 청산가 " : "Est. liquidation ") + price(p.liquidation),
    (ko ? "청산까지 거리 " : "Gap to liquidation ") + fmt(p.distancePct) + "%",
    (ko ? "표시가격 " : "Mark price ") + price(p.mark),
    p.entry !== undefined && (ko ? "진입가 " : "Entry price ") + price(p.entry),
    p.size !== undefined && (ko ? "수량 " : "Size ") + fmt(p.size) + " BTC",
    p.leverage !== undefined && (ko ? "레버리지 " : "Leverage ") + fmt(p.leverage) + (ko ? "배" : "×"),
    p.unrealizedPnl !== undefined && (ko ? "미실현 손익 " : "Unrealized PnL ") + price(p.unrealizedPnl),
  ].filter(Boolean).join("\n");
}

// Accept only an unambiguous, complete single-field clause in free text. In particular,
// never search backwards from a price or let a second label inherit the first one's value.
function exactClaim(line: string, p: Reading) {
  const token = line.match(/[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g);
  if (token?.length !== 1 || line.includes("@")) return false;
  const n = Number(token[0].replace(/,/g, ""));
  const claim = line.replace(token[0], "@").replace(/\s+/g, "").toLowerCase()
    .replace(/^(지금|현재)/, "").replace(/(예요|이에요|입니다|남았어요)$/, "");
  if (/^(청산까지|청산가까지|거리|청산거리|청산까지거리|distancetoliquidation|gap)(는|은|가|이|is|:)?@(%|퍼센트)$/.test(claim))
    return n === p.distancePct;
  if (/^(레버리지|leverage)(는|은|is|:)?@(배|x|×)$/.test(claim)) return n === p.leverage;
  if (/^(수량|포지션크기|size)(은|는|is|:)?@btc$/.test(claim)) return n === p.size;
  const money = claim.replace(/@usdt/g, "@");
  const label = money.match(/^(?:the)?([^@]+?)(?:은|는|이|is|:)?@$/)?.[1]
    ?? money.match(/^@(?:가|이|is)?(?:현재|지금|thecurrent|the)?([^@]+)$/)?.[1];
  if (!label) return false;
  if (/^(예상)?청산가{1,2}$|^(estimated)?liquidationprice$/.test(label)) return n === p.liquidation;
  if (/^진입가{1,2}$|^entryprice$/.test(label)) return n === p.entry;
  if (/^표시가{1,2}$|^표시가격$|^markprice$/.test(label)) return n === p.mark;
  if (/^(미실현)?손익$|^(unrealized)?p[&]?nl$/.test(label)) return n === p.unrealizedPnl;
  if (/^(미실현)?이익$|^(unrealized)?profit$/.test(label)) return n >= 0 && n === p.unrealizedPnl;
  if (/^(미실현)?손실$|^(unrealized)?loss$/.test(label))
    return p.unrealizedPnl !== undefined && p.unrealizedPnl < 0 && !token[0].startsWith("+") && Math.abs(n) === -p.unrealizedPnl;
  return false;
}

export function positionErrors(reply: string, position?: Position) {
  const p = position?.status === "ok" ? position : undefined;
  const bad: number[] = [];
  const risk = /청산|진입가|표시가|마크가|평단|미실현|손익|수량|레버리지|포지션|liquidat|entry|mark price|unrealized|p&?nl|leverage|position|distance|gap|위험|거리|남았/i;
  const normalized = strip(reply.normalize("NFKC"));
  for (const raw of normalized.split(/[\n!?]|[.](?!\d)/)) {
    const line = raw.trim();
    const values = numbers(line);
    if (!values.length) continue;
    const money = /\d\s*(?:usdt?|usdc|btc|달러|배|x\b|×)|\$/i.test(line);
    const quotesPrice = p && values.some(n => [p.mark, p.liquidation, p.entry].includes(n));
    const accountAmount = money && (p || risk.test(normalized) || /이익|손실|profit|loss/i.test(line));
    const percentage = (p || risk.test(normalized)) && /%|퍼센트|프로/.test(line);
    if (!risk.test(line) && !quotesPrice && !accountAmount && !percentage) continue;
    if (!p || !exactClaim(line, p)) bad.push(...values);
  }
  return bad;
}
