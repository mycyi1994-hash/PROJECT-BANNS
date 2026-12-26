/** Public spot evidence. Only completed, consecutive UTC candles are comparable. */
export const intervals = { "15m": 900000, "1h": 3600000, "4h": 14400000, "1d": 86400000 };
export type Interval = keyof typeof intervals;
export type Candle = { at: number; open: number; high: number; low: number; close: number; volume: number };
export type Evidence = ReturnType<typeof evidence>;

export function evidence(symbol: string, interval: Interval, raw: unknown, now: number, keep = 21) {
  if (!Array.isArray(raw) || !Object.hasOwn(intervals, interval) || !/^[A-Z0-9]{2,12}USDT$/.test(symbol))
    throw Error("candles");
  const span = intervals[interval];
  const bars: Candle[] = [];
  /** The candle still being drawn. For looking at only: nothing is concluded from it. */
  let open: Candle | undefined;
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 7) throw Error("candles");
    const [at, first, high, low, close, volume, until] = row.map(Number);
    if (!Number.isSafeInteger(at) || at % span || until !== at + span - 1) throw Error("candles");
    if (
      ![first, high, low, close, volume].every(Number.isFinite) ||
      low <= 0 ||
      volume < 0 ||
      high < Math.max(first, close) ||
      low > Math.min(first, close) ||
      (bars.length && at !== bars[bars.length - 1].at + span)
    )
      throw Error("candles");
    const bar = { at, open: first, high, low, close, volume };
    if (until >= now) open = bar;
    else bars.push(bar);
  }
  const last = bars[bars.length - 1];
  if (bars.length < 21 || last.at + span !== Math.floor(now / span) * span) throw Error("stale candles");
  const prev = bars.slice(-21, -1);
  const mean = prev.reduce((n, bar) => n + bar.volume, 0) / prev.length;
  const upper = Math.max(...prev.map((b) => b.high));
  const lower = Math.min(...prev.map((b) => b.low));
  return {
    bars: bars.slice(-keep),
    open,
    facts: {
      source: "Binance Spot",
      symbol,
      interval,
      closedAt: new Date(last.at + span).toISOString(),
      close: last.close,
      high: last.high,
      low: last.low,
      previous20High: upper,
      previous20Low: lower,
      volumeVs20Average: mean ? Number((last.volume / mean).toFixed(2)) : null,
      range: last.close > upper ? "above" : last.close < lower ? "below" : "inside",
      rejectedHigh: last.high > upper && last.close <= upper,
      rejectedLow: last.low < lower && last.close >= lower,
    },
  };
}

export async function fetchEvidence(
  symbol: string,
  interval: Interval,
  fetcher: typeof fetch = fetch,
  now = Date.now,
  keep = 21,
  /** Where the candles come from: Binance spot, or the Aster test exchange that the wallet's orders go to. */
  from: "binance" | "aster" = "binance",
) {
  if (!/^[A-Z0-9]{2,12}USDT$/.test(symbol) || !Object.hasOwn(intervals, interval)) throw Error("market");
  const query = new URLSearchParams({ symbol, interval, limit: String(keep + 1) });
  const klines =
    from === "aster"
      ? "https://fapi.asterdex-testnet.com/fapi/v3/klines?"
      : "https://data-api.binance.vision/api/v3/klines?";
  const r = await fetcher(klines + query, {
    signal: AbortSignal.timeout(6000),
    redirect: "error",
    cache: "no-store",
    credentials: "omit",
  });
  if (!r.ok) throw Error("market");
  return evidence(symbol, interval, await r.json(), now(), keep);
}

/** A chart on the user's screen: real candles, with a line at a price they named. */
/** Something drawn at a price: a wall of resting orders (in coins), or a liquidation zone (in dollars). */
/** `longsEst` and `shortsEst` are estimated zones; `longs` and `shorts` are where real positions are liquidated. */
export type ChartMark = {
  kind: "bid" | "ask" | "longs" | "shorts" | "longsEst" | "shortsEst";
  price: number;
  amount: number;
};
export type ChartView = { symbol: string; interval: Interval; level?: number; levels?: ChartMark[] };
const ASKS: [RegExp, "book" | "liquidations" | "positioning" | "whales" | "onchain"][] = [
  [/매수\s?벽|매도\s?벽|매수매도\s?벽|호가|오더\s?북|물량\s?벽|\border ?book\b|\bwalls?\b|\bdepth\b/i, "book"],
  [/청산\s?맵|청산\s?지도|청산\s?구간|청산\s?물량|청산\s?레벨|청산\s?히트맵|\bliquidation/i, "liquidations"],
  [/펀딩|펀비|미결제|\boi\b|open interest|롱\s?숏\s?비|롱숏|\bfunding\b|long.?short/i, "positioning"],
  [/고래|세력|큰\s?손|스마트\s?머니|\bwhales?\b|smart money/i, "whales"],
  [/온체인|on-?chain|스테이블|거래소\s?(?:입출금|유입|유출)|멤풀|mempool|공포.?탐욕|fear|mvrv|활성\s?주소/i, "onchain"],
];
/** Which readings beside the candles a sentence asks about, and for which pair. */
export function structureAsk(
  text: string,
): { symbol: string; wants: ("book" | "liquidations" | "positioning" | "whales" | "onchain")[] } | undefined {
  if (text.length > 120) return undefined;
  const wants = ASKS.filter(([re]) => re.test(text)).map(([, w]) => w);
  if (!wants.length) return undefined;
  return { symbol: (COINS.find(([x]) => x.test(text))?.[1] ?? "BTC") + "USDT", wants };
}
const COINS: [RegExp, string][] = [
  [/비트\s?코인|비트(?!겟)|\bbtc/i, "BTC"],
  [/이더|\beth/i, "ETH"],
  [/솔라나|\bsol\b|\bsolusdt/i, "SOL"],
  [/리플|\bxrp/i, "XRP"],
  [/비앤비|바이낸스\s?코인|\bbnb/i, "BNB"],
  [/도지|\bdoge/i, "DOGE"],
];
const SPANS: [RegExp, Interval][] = [
  [/15\s?(?:분|m\b|min)/i, "15m"],
  [/4\s?(?:시간|h\b|hour)/i, "4h"],
  [/1?\s?시간\s?봉|1\s?(?:시간|h\b|hour)|hourly/i, "1h"],
  [/일봉|하루|1\s?(?:일|d\b|day)|daily/i, "1d"],
];
/** "btc 차트", "이더 일봉 보여줘", "show me the 4h chart": which chart a sentence asks to see, if it asks for one. */
export function chartAsk(text: string): ChartView | undefined {
  if (text.length > 80) return undefined;
  const chart = /차트|캔들|\bcharts?\b|\bcandles?\b/i.test(text),
    shown = /보여|띄워|열어|그려|그어|\b(?:show|open|draw|pull up)\b/i.test(text);
  // "46,000 선 그어 줘": a price to draw a line at.
  const line = text.match(/(?<![\d,.])(\d{1,3}(?:,\d{3})+|\d{3,})(?:\.\d+)?\s*(?:에\s?)?(?:선|라인|\bline\b)/i);
  const bars = /(?:분|시간|일)\s?봉/.test(text);
  if (!(chart || (bars && shown) || (line && shown))) return undefined;
  // "차트만 보니까 지친다" talks about charts; it does not ask for one.
  const rest = text.replace(/차트|캔들|charts?|candles?/gi, "").trim();
  if (!shown && !line && !(rest.length <= 14 && !/[가-힣]{2,}(?:니까|는데|어서|아서|지만|다가)/.test(rest)))
    return undefined;
  if (/(?:만|만\s?계속)\s?(?:보|쳐다)/.test(text)) return undefined;
  return {
    symbol: (COINS.find(([x]) => x.test(text))?.[1] ?? "BTC") + "USDT",
    interval: SPANS.find(([x]) => x.test(text))?.[1] ?? "4h",
    ...(line ? { level: Number(line[0].replace(/[^\d.]/g, "")) } : {}),
  };
}

/** Kept with a message as text, so a chart is still there when the conversation is opened again. */
const MARK =
  /\s*\[\[chart:([A-Z0-9]{2,12}USDT):(15m|1h|4h|1d)(?::(\d+(?:\.\d+)?))?((?:~(?:longsEst|shortsEst|longs|shorts|bid|ask)@\d+(?:\.\d+)?@\d+(?:\.\d+)?){0,8})\]\]/g;
export const packCharts = (text: string, charts: ChartView[]) =>
  text +
  charts
    .map(
      (c) =>
        `\n[[chart:${c.symbol}:${c.interval}${c.level ? ":" + c.level : ""}${(c.levels ?? [])
          .slice(0, 8)
          .map((m) => `~${m.kind}@${m.price}@${m.amount}`)
          .join("")}]]`,
    )
    .join("");
export function unpackCharts(body: string): { text: string; charts: ChartView[] } {
  const charts = [...body.matchAll(MARK)].map((m) => {
    const marks = [...m[4].matchAll(/~(longsEst|shortsEst|longs|shorts|bid|ask)@([\d.]+)@([\d.]+)/g)].map((x) => ({
      kind: x[1] as ChartMark["kind"],
      price: Number(x[2]),
      amount: Number(x[3]),
    }));
    return {
      symbol: m[1],
      interval: m[2] as Interval,
      ...(m[3] ? { level: Number(m[3]) } : {}),
      ...(marks.length ? { levels: marks } : {}),
    };
  });
  return { text: body.replace(MARK, ""), charts };
}
