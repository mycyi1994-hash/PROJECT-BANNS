import type { Market, TokenId } from "./model";

/* ------------------------------------------------------------------ *
 * Live prices from Binance's public market data (no key, CORS open).  *
 * The sample portfolio and trade history were written at the sample   *
 * prices; once the live price of a token is known, their price levels *
 * are moved to it, with sizes moved the other way, so every dollar     *
 * amount stays as written. The move is learned once and kept.          *
 * ------------------------------------------------------------------ */

const API = "https://data-api.binance.vision/api/v3";
const PAIRS: Partial<Record<TokenId, string>> = { BTC: "BTCUSDT", ETH: "ETHUSDT", BNB: "BNBUSDT", SOL: "SOLUSDT" };
/** The prices the sample data was written at (seedMarket). */
export const SAMPLE: Partial<Record<TokenId, number>> = { BTC: 87420, ETH: 3112, BNB: 692.4, SOL: 148.2 };
const KEY = "banns.pricescale.v1";

type Scale = Partial<Record<TokenId, number>>;
let scale: Scale = (() => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Scale) ?? {};
  } catch {
    return {};
  }
})();
const listeners = new Set<() => void>();

/** Live price over sample price for a token; 1 until the live price is known. */
export const scaleOf = (token: TokenId) => scale[token] ?? 1;

export function onScale(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}

function learn(token: TokenId, live: number) {
  const sample = SAMPLE[token];
  if (!sample || scale[token] || !(live > 0)) return;
  scale = { ...scale, [token]: live / sample };
  try {
    localStorage.setItem(KEY, JSON.stringify(scale));
  } catch {
    /* in memory only */
  }
  listeners.forEach((f) => f());
}

const tokens = Object.keys(PAIRS) as TokenId[];
const symbols = encodeURIComponent(JSON.stringify(tokens.map((k) => PAIRS[k])));

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Binance ${r.status}`);
  return (await r.json()) as T;
}

/** Last price and 24 h change for each token. */
export async function tickers(): Promise<Partial<Record<TokenId, { price: number; change: number }>>> {
  const rows = await get<{ symbol: string; lastPrice: string; priceChangePercent: string }[]>(`/ticker/24hr?symbols=${symbols}`);
  const out: Partial<Record<TokenId, { price: number; change: number }>> = {};
  for (const k of tokens) {
    const row = rows.find((r) => r.symbol === PAIRS[k]);
    if (!row) continue;
    out[k] = { price: +row.lastPrice, change: +row.priceChangePercent };
    learn(k, +row.lastPrice);
  }
  return out;
}

/** The last 32 hourly closes for each token, for the small charts. */
export async function lines(): Promise<Partial<Record<TokenId, number[]>>> {
  const all = await Promise.all(tokens.map((k) => get<[number, string, string, string, string][]>(`/klines?symbol=${PAIRS[k]}&interval=1h&limit=32`).then((rows) => [k, rows.map((r) => +r[4])] as const)));
  return Object.fromEntries(all);
}

/** Put live numbers into the market, leaving stablecoins and anything missing as they were. */
export function merge(m: Market, t: Awaited<ReturnType<typeof tickers>>, l?: Awaited<ReturnType<typeof lines>>): Market {
  const next = { ...m };
  for (const k of tokens) {
    const q = t[k];
    if (!q) continue;
    next[k] = { price: q.price, change: q.change, points: l?.[k]?.length ? l[k]! : next[k].points };
  }
  return next;
}
