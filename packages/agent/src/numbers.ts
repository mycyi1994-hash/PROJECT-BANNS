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


/** Account values must match the corresponding field of this turn's read.
 * A value in an old message, an alert policy or the leverage field is not a liquidation distance. */
export function positionErrors(reply: string, position?: Position) {
  const p = position?.status === "ok" ? position : undefined;
  const bad: number[] = [];
  for (const sentence of strip(reply).split(/[\n!?]|[.](?!\d)/)) {
    for (const match of sentence.matchAll(/([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(%|퍼센트|프로|배|x\b|usd[tc]?|btc)?/gi)) {
      const before = sentence.slice(0, match.index).trim().split(/[,·]/).pop()!.slice(-32);
      const unit = match[2]?.toLowerCase();
      const n = Number(match[1].replace(/,/g, ""));
      let value: number | undefined;
      if (unit === "배" || unit === "x") value = p?.leverage;
      else if (unit === "%" || unit === "퍼센트" || unit === "프로") {
        if (/기준|규칙|threshold|limit/i.test(before) && !/거리|남|distance|gap/i.test(before)) continue;
        if (!/청산|남|거리|위험|liquidat|distance|gap|risk/i.test(sentence) && !p) continue;
        value = p?.distancePct;
      } else if (/손익|미실현|이익|손실|p[&n]l|unrealized|profit|loss/i.test(before)) {
        value = p?.unrealizedPnl;
        if (/손실|loss/i.test(before) && value !== undefined && value < 0 && !match[1].startsWith("+")) value = Math.abs(value);
      } else if (/진입가|entry price/i.test(before)) value = p?.entry;
      else if (/표시가|mark price/i.test(before)) value = p?.mark;
      else if (/청산가|liquidation price/i.test(before)) value = p?.liquidation;
      else if (unit === "btc" && /포지션|position|size|수량/i.test(sentence)) value = p?.size;
      else continue;
      if (value === undefined || n !== value) bad.push(n);
    }
  }
  return bad;
}
