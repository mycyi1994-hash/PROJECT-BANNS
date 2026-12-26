/**
 * What Banns can look up beside the candles, each put together from the sources that have it. A source that
 * does not answer is left out; when none answers the reading fails, and Banns says it has no data.
 */
import type { ChartMark, Interval } from "./market";
import { nanoCohort, nanoOnchain, nanoWalls, nanoWhales } from "./nano";
import { fetchBook, fetchLiquidations, fetchOnchain, fetchPositioning, type Fetcher } from "./structure";

export type Reading = { data: object; origin: string; marks?: ChartMark[]; interval?: Interval };
const tried = <T>(p: Promise<T>) => p.catch(() => undefined);
const coin = (symbol: string) => symbol.replace(/USDT$/, "");
const from = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(", ");
const some = (...parts: unknown[]) => {
  if (!parts.some(Boolean)) throw Error("source");
};

/** Walls: what rests near the price right now, and what has stayed in the book for hours or days. */
export async function readBook(symbol: string, fetcher: Fetcher = fetch, now = Date.now()): Promise<Reading> {
  const [near, lasting] = await Promise.all([
    tried(fetchBook(symbol, fetcher)),
    tried(nanoWalls(symbol, fetcher, now)),
  ]);
  some(near, lasting);
  const far = (lasting?.walls ?? []).filter((w) => Math.abs(w.distancePct) <= 10);
  const marks: ChartMark[] = [
    ...(near?.bidWalls ?? []).map((w) => ({ kind: "bid" as const, price: w.price, amount: w.usd })),
    ...(near?.askWalls ?? []).map((w) => ({ kind: "ask" as const, price: w.price, amount: w.usd })),
    ...far.slice(0, 4).map((w) => ({ kind: w.side, price: w.price, amount: w.usd })),
  ].slice(0, 8);
  return {
    data: { ...(near ? { nearThePriceNow: near } : {}), ...(lasting ? { lastingWalls: lasting } : {}) },
    origin: from(near && "OKX", lasting && "NanoTrading"),
    marks,
    interval: far.length ? "4h" : "15m",
  };
}

export async function readPositioning(symbol: string, fetcher: Fetcher = fetch, now = Date.now()): Promise<Reading> {
  const [market, large] = await Promise.all([
    tried(fetchPositioning(symbol, fetcher)),
    tried(nanoCohort(coin(symbol), fetcher, now)),
  ]);
  some(market, large);
  const { liquidatedBelow: _b, liquidatedAbove: _a, ...accounts } = large ?? ({} as NonNullable<typeof large>);
  return {
    data: { ...(market ? { wholeMarket: market } : {}), ...(large ? { largeAccounts: accounts } : {}) },
    origin: from(market && "OKX", large && "NanoTrading"),
  };
}

/** Liquidations: what was really force-closed, where real large positions are liquidated, and an estimate for the rest. */
export async function readLiquidations(symbol: string, fetcher: Fetcher = fetch, now = Date.now()): Promise<Reading> {
  const [market, large] = await Promise.all([
    tried(fetchLiquidations(symbol, fetcher, now)),
    tried(nanoCohort(coin(symbol), fetcher, now)),
  ]);
  some(market, large);
  const real = large ? [...large.liquidatedBelow, ...large.liquidatedAbove] : [];
  const guessed = market ? [...market.estimate.longsBelow, ...market.estimate.shortsAbove] : [];
  return {
    data: {
      ...(market ? { price: market.price, reallyLiquidated: { market: market.market, ...market.happened } } : {}),
      ...(large
        ? {
            realLargePositions: {
              source: large.source,
              ageSeconds: large.ageSeconds,
              liquidatedBelow: large.liquidatedBelow,
              liquidatedAbove: large.liquidatedAbove,
            },
          }
        : {}),
      ...(market ? { estimateForTheWholeMarket: market.estimate } : {}),
      drawnOnTheirChart: real.length ? "the real large positions and the estimate" : "the estimate",
    },
    origin: from(market && "OKX", large && "NanoTrading"),
    marks: [...real, ...guessed].slice(0, 8),
    interval: "4h",
  };
}

export async function readWhales(symbol: string, fetcher: Fetcher = fetch, now = Date.now()): Promise<Reading> {
  const [whales, large] = await Promise.all([
    tried(nanoWhales(coin(symbol), fetcher, now)),
    tried(nanoCohort(coin(symbol), fetcher, now)),
  ]);
  some(whales, large);
  return {
    data: { ...(whales ? { hyperliquidWhales: whales } : {}), ...(large ? { largeAccounts: large } : {}) },
    origin: "NanoTrading",
  };
}

export async function readOnchain(fetcher: Fetcher = fetch, now = Date.now()): Promise<Reading> {
  const [open, series] = await Promise.all([tried(fetchOnchain(fetcher)), tried(nanoOnchain(fetcher, now))]);
  some(open, series);
  return {
    data: {
      ...(series ? { chains: series } : {}),
      ...(open ?? {}),
      notAvailable: ["exchange inflows and outflows", "miner balances"],
    },
    origin: from(series && "NanoTrading", open && "DefiLlama, mempool.space, alternative.me"),
  };
}
