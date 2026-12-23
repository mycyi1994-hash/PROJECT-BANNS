/**
 * The number rule: every number in a reply must come from this turn's tool results, the user's own
 * words or saved memories. A number the model made up, or worked out itself, fails the check and the
 * reply is rewritten. Only small counts are exempt, never percentages, leverage, quantities or money.
 */
import type { Position } from "./tools";

const strip = (text: string) =>
  text
    .replace(/−/g, "-")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/0x[0-9a-fA-F]+/g, " ")
    .replace(/\b(?:claude|gpt)-[\w.-]+/gi, " ");

export function numbers(text: string): number[] {
  return (strip(text).match(/[+-]?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/g) ?? [])
    .map((n) => Number(n.replace(/,/g, "")))
    .filter(Number.isFinite);
}

/**
 * Figures that are not claims about a market or an account, so nothing has to source them: how long to
 * step away for, and a plain ratio carried through a condition ("2배로 올리면 손실도 2배").
 */
function plain(text: string) {
  const pause =
    /쉬(?!지\s?(?:도\s?)?않)|자리를?\s?비|기다려|미뤄|미루|내려놓|멈춰|멈추|산책|눈을?\s?떼|\b(?:break|pause|wait|step away|walk away|sleep on)\b/i;
  const market =
    /가격|올랐|올라|내렸|내려갔|떨어|상승|하락|손익|수익|손실|청산|봉|\b(?:price|fell|rose|up|down|loss|profit|candle)\b/i;
  return text
    .split(/(?<=[!?\n])|(?<=(?<!\d)\.\s)/)
    .map((line) => {
      let out = line.replace(
        /(?<![\d.,])([2-9]|10)\s?(?:배|x\b|×|times\b)([^.!?\n]*?(?:면|때|\bif\b|\bwhen\b|\bmeans\b)[^.!?\n]*?)(?<![\d.,])\1\s?(?:배|x\b|×|times\b)/gi,
        " $2 ",
      );
      out = out.replace(
        /\b(if|when)\b([^.!?\n]*?)(?<![\d.,])([2-9]|10)(?:x\b|\s?times\b)([^.!?\n]*?)(?<![\d.,])\3(?:x\b|\s?times\b)/gi,
        " $1$2$4 ",
      );
      if (pause.test(line) && !market.test(line))
        out = out.replace(/(?<![\d.,])(\d{1,2})\s?(분|시간|minutes?|hours?)/gi, (all, n, unit) =>
          Number(n) <= (/분|min/i.test(unit) ? 60 : 24) ? " " : all,
        );
      return out;
    })
    .join("");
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
  const claims = plain(strip(reply)).replace(
    /(?<![\d.,+-])(?:10|[0-9])(?=\s*(?:개|건|번|가지|명|items?\b|steps?\b|times?\b))/gi,
    "",
  );
  return [...new Set(numbers(claims))].filter((n) => !known.some((k) => states(n, k)));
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
    p.liquidation !== undefined && (ko ? "예상 청산가 " : "Est. liquidation ") + price(p.liquidation),
    p.distancePct !== undefined && (ko ? "청산까지 거리 " : "Gap to liquidation ") + fmt(p.distancePct) + "%",
    p.stop !== undefined && (ko ? "손절 " : "Stop ") + price(p.stop),
    (ko ? "표시가격 " : "Mark price ") + price(p.mark),
    p.entry !== undefined && (ko ? "진입가 " : "Entry price ") + price(p.entry),
    p.size !== undefined && (ko ? "수량 " : "Size ") + fmt(p.size) + " " + p.symbol.replace(/USDT$/, ""),
    p.leverage !== undefined && (ko ? "레버리지 " : "Leverage ") + fmt(p.leverage) + (ko ? "배" : "×"),
    p.unrealizedPnl !== undefined && (ko ? "미실현 손익 " : "Unrealized PnL ") + price(p.unrealizedPnl),
  ]
    .filter(Boolean)
    .join("\n");
}

// Accept only an unambiguous, complete single-field clause in free text. In particular,
// never search backwards from a price or let a second label inherit the first one's value.
function exactClaim(line: string, p: Reading) {
  const token = line.match(/[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g);
  if (token?.length !== 1 || line.includes("@")) return false;
  const n = Number(token[0].replace(/,/g, ""));
  const claim = line
    .replace(token[0], "@")
    .replace(/\s+/g, "")
    .toLowerCase()
    .replace(/^(지금|현재)/, "")
    .replace(/(예요|이에요|입니다|남았어요)$/, "");
  if (
    /^(청산까지|청산가까지|거리|청산거리|청산까지거리|distancetoliquidation|gap)(는|은|가|이|is|:)?@(%|퍼센트)$/.test(
      claim,
    )
  )
    return n === p.distancePct;
  if (/^(레버리지|leverage)(는|은|is|:)?@(배|x|×)$/.test(claim)) return n === p.leverage;
  if (/^(수량|포지션크기|size)(은|는|is|:)?@btc$/.test(claim)) return n === p.size;
  const money = claim.replace(/@usdt/g, "@");
  const label =
    money.match(/^(?:the)?([^@]+?)(?:은|는|이|is|:)?@$/)?.[1] ??
    money.match(/^@(?:가|이|is)?(?:현재|지금|thecurrent|the)?([^@]+)$/)?.[1];
  if (!label) return false;
  if (/^(예상)?청산가{1,2}$|^(estimated)?liquidationprice$/.test(label)) return n === p.liquidation;
  if (/^진입가{1,2}$|^entryprice$/.test(label)) return n === p.entry;
  if (/^손절(가{1,2}|선)?$|^stop(price)?$/.test(label)) return n === p.stop;
  if (/^표시가{1,2}$|^표시가격$|^markprice$/.test(label)) return n === p.mark;
  if (/^(미실현)?손익$|^(unrealized)?p[&]?nl$/.test(label)) return n === p.unrealizedPnl;
  if (/^(미실현)?이익$|^(unrealized)?profit$/.test(label)) return n >= 0 && n === p.unrealizedPnl;
  if (/^(미실현)?손실$|^(unrealized)?loss$/.test(label))
    return (
      p.unrealizedPnl !== undefined &&
      p.unrealizedPnl < 0 &&
      !token[0].startsWith("+") &&
      Math.abs(n) === -p.unrealizedPnl
    );
  return false;
}

/** The same reading as something to say aloud: the side, the room left and the result so far. */
export function positionSpeech(p: Reading, lang: "ko" | "en") {
  const ko = lang === "ko";
  const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const coin = p.symbol.replace(/USDT$/, "") === "BTC" ? (ko ? "비트코인" : "Bitcoin") : p.symbol.replace(/USDT$/, "");
  const side = p.side === "LONG" ? (ko ? "롱" : "long") : ko ? "숏" : "short";
  const pnl = p.unrealizedPnl;
  // From the wallet there is a stop instead of a liquidation price: that is the plan, so that is what is said.
  if (p.distancePct === undefined) {
    const now = pnl === undefined ? "" : fmt(Math.abs(pnl));
    return ko
      ? `${coin} ${side}, ${fmt(p.entry ?? p.mark)}에 들어가서` +
          (now ? ` 지금 ${now} USDT ${pnl! < 0 ? "손실" : "이익"}이에요.` : " 들고 있어요.") +
          (p.stop === undefined ? " 손절은 없어요." : ` 손절은 ${fmt(p.stop)}에 걸려 있어요.`)
      : `Your ${coin} ${side} from ${fmt(p.entry ?? p.mark)}` +
          (now ? ` is ${pnl! < 0 ? "down" : "up"} ${now} USDT.` : " is open.") +
          (p.stop === undefined ? " It has no stop." : ` The stop is at ${fmt(p.stop)}.`);
  }
  return ko
    ? `방금 조회한 ${coin} ${side}은 청산가까지 ${fmt(p.distancePct)}퍼센트 남았어요.` +
        (pnl === undefined ? "" : ` 지금 ${pnl < 0 ? "손실" : "이익"}은 ${fmt(Math.abs(pnl))} USDT예요.`)
    : `Your ${coin} ${side} is ${fmt(p.distancePct)} percent from estimated liquidation as of now.` +
        (pnl === undefined ? "" : ` It is ${pnl < 0 ? "down" : "up"} ${fmt(Math.abs(pnl))} USDT.`);
}

/**
 * Figures the user gave may be talked about, not confirmed: "말씀하신 97,500 진입이면" is a discussion,
 * "청산가는 97,500이에요" would be a reading Banns never took.
 */
const THEIRS =
  /말씀하신|하셨|정하신|잡으신|잡아\s?두신|적어\s?두신|이라면|라면|다면|으면|이면|\b(?:you (?:said|mentioned|told|planned|set|wrote)|your (?:plan|stop|rule|principle)|if)\b/i;
const READING = /청산|손익|미실현|표시가|마크가|liquidat|p&?nl|unrealized|mark price/i;

export function positionErrors(reply: string, position?: Position, own: string[] = []) {
  const told = own.flatMap(numbers);
  const p = position?.status === "ok" ? position : undefined;
  const bad: number[] = [];
  const risk =
    /청산|진입가|표시가|마크가|평단|미실현|손익|수량|레버리지|포지션|liquidat|entry|mark price|unrealized|p&?nl|leverage|position|distance|gap|위험|거리|남았/i;
  const normalized = plain(strip(reply.normalize("NFKC")));
  for (const raw of normalized.split(/[\n!?]|[.](?!\d)/)) {
    const line = raw.trim();
    const values = numbers(line);
    if (!values.length) continue;
    const money = /\d\s*(?:usdt?|usdc|btc|달러|배|x\b|×)|\$/i.test(line);
    const quotesPrice = p && values.some((n) => [p.mark, p.liquidation, p.entry, p.stop].includes(n));
    const accountAmount = money && (p || risk.test(normalized) || /이익|손실|profit|loss/i.test(line));
    const percentage = (p || risk.test(normalized)) && /%|퍼센트|프로/.test(line);
    if (!risk.test(line) && !quotesPrice && !accountAmount && !percentage) continue;
    if (values.every((n) => told.includes(n)) && (THEIRS.test(line) || (!p && !READING.test(line)))) continue;
    if (!p || !exactClaim(line, p)) bad.push(...values);
  }
  return bad;
}
