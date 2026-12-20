/** Public spot evidence. Only completed, consecutive UTC candles are comparable. */
export const intervals = { "15m": 900000, "1h": 3600000, "4h": 14400000, "1d": 86400000 };
export type Interval = keyof typeof intervals;
export type Candle = { at: number; open: number; high: number; low: number; close: number; volume: number };
export type Evidence = ReturnType<typeof evidence>;

export function evidence(symbol: string, interval: Interval, raw: unknown, now: number) {
  if (!Array.isArray(raw) || !Object.hasOwn(intervals, interval) || !/^[A-Z0-9]{2,12}USDT$/.test(symbol)) throw Error("candles");
  const span = intervals[interval];
  const bars: Candle[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 7) throw Error("candles");
    const [at, open, high, low, close, volume, until] = row.map(Number);
    if (!Number.isSafeInteger(at) || at % span || until !== at + span - 1) throw Error("candles");
    if (until >= now) continue;
    if (![open, high, low, close, volume].every(Number.isFinite) || low <= 0 || volume < 0 ||
      high < Math.max(open, close) || low > Math.min(open, close) ||
      (bars.length && at !== bars[bars.length - 1].at + span)) throw Error("candles");
    bars.push({ at, open, high, low, close, volume });
  }
  const last = bars[bars.length - 1];
  if (bars.length < 21 || last.at + span !== Math.floor(now / span) * span) throw Error("stale candles");
  const prev = bars.slice(-21, -1);
  const mean = prev.reduce((n, bar) => n + bar.volume, 0) / prev.length;
  const upper = Math.max(...prev.map(b => b.high));
  const lower = Math.min(...prev.map(b => b.low));
  return {
    bars: bars.slice(-21),
    facts: {
      source: "Binance Spot", symbol, interval, closedAt: new Date(last.at + span).toISOString(),
      close: last.close, high: last.high, low: last.low, previous20High: upper, previous20Low: lower,
      volumeVs20Average: mean ? Number((last.volume / mean).toFixed(2)) : null,
      range: last.close > upper ? "above" : last.close < lower ? "below" : "inside",
      rejectedHigh: last.high > upper && last.close <= upper,
      rejectedLow: last.low < lower && last.close >= lower,
    },
  };
}

export async function fetchEvidence(symbol: string, interval: Interval, fetcher: typeof fetch = fetch, now = Date.now) {
  if (!/^[A-Z0-9]{2,12}USDT$/.test(symbol) || !Object.hasOwn(intervals, interval)) throw Error("market");
  const query = new URLSearchParams({ symbol, interval, limit: "22" });
  const r = await fetcher("https://data-api.binance.vision/api/v3/klines?" + query, {
    signal: AbortSignal.timeout(6000), redirect: "error", cache: "no-store", credentials: "omit",
  });
  if (!r.ok) throw Error("market");
  return evidence(symbol, interval, await r.json(), now());
}
