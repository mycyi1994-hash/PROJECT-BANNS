/**
 * What a crypto trader looks at beside the candles, from public data that needs no key: resting orders in the
 * book, how the perpetual market is positioned, liquidations, and a few on-chain readings. Every figure here
 * is read from the named source or computed from it by the fixed arithmetic below. Nothing is predicted.
 * Derivatives: OKX USDT perpetuals. On-chain: DefiLlama, mempool.space. Sentiment: alternative.me.
 */
export type Fetcher = typeof fetch;
const OKX = "https://www.okx.com/api/v5";
const HOUR = 3600_000;
export const STRUCTURE_COINS = ["BTC", "ETH", "SOL", "BNB", "XRP", "DOGE"] as const;
const inst = (symbol: string) => {
  const coin = symbol.replace(/USDT$/, "");
  if (!(STRUCTURE_COINS as readonly string[]).includes(coin)) throw Error("symbol");
  return { coin, id: coin + "-USDT-SWAP" };
};
async function get(fetcher: Fetcher, url: string): Promise<any> {
  const r = await fetcher(url, { signal: AbortSignal.timeout(6000), redirect: "error" });
  if (!r.ok) throw Error("source");
  return r.json();
}
const okx = async (fetcher: Fetcher, path: string) => {
  const j = await get(fetcher, OKX + path);
  if (j?.code !== "0" || !Array.isArray(j.data)) throw Error("source");
  return j.data as any[];
};
const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;
/** A round price step near `size`: 1, 2 or 5 times a power of ten. */
export function nice(size: number) {
  const p = 10 ** Math.floor(Math.log10(size));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= size)!;
}
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

export type Mark = { kind: "bid" | "ask" | "longs" | "shorts"; price: number; amount: number };
export type Wall = { price: number; coins: number; usd: number; timesTypical: number };
/**
 * Where resting orders pile up. The book is cut into equal price steps on each side; a wall is a step holding
 * at least twice the typical step. Its price is the single level inside it with the most resting.
 * A wall is an order that can be pulled at any moment: it says where size is waiting now, not what will hold.
 */
export function walls(book: { bids: string[][]; asks: string[][] }, contract: number) {
  const side = (rows: string[][]) => rows.map((r) => ({ price: Number(r[0]), coins: Number(r[1]) * contract }));
  const bids = side(book.bids),
    asks = side(book.asks);
  if (bids.length < 20 || asks.length < 20) throw Error("source");
  const mid = (bids[0].price + asks[0].price) / 2;
  // Both sides are read over the same distance, so their totals can be compared.
  const reach = Math.min(mid - Math.min(...bids.map((b) => b.price)), Math.max(...asks.map((a) => a.price)) - mid);
  const step = nice(mid * 0.001);
  const find = (rows: { price: number; coins: number }[], sign: 1 | -1) => {
    const near = rows.filter((r) => Math.abs(r.price - mid) <= reach);
    const buckets = new Map<number, { coins: number; top: { price: number; coins: number } }>();
    for (const r of near) {
      const k = Math.floor(r.price / step);
      const b = buckets.get(k) ?? { coins: 0, top: r };
      b.coins += r.coins;
      if (r.coins > b.top.coins) b.top = r;
      buckets.set(k, b);
    }
    const typical = median([...buckets.values()].map((b) => b.coins));
    const found: Wall[] = [...buckets.values()]
      .filter((b) => typical > 0 && b.coins >= typical * 2)
      .sort((a, b) => b.coins - a.coins)
      .slice(0, 3)
      .map((b) => ({
        price: b.top.price,
        coins: round(b.coins, b.coins >= 100 ? 0 : 1),
        usd: Math.round(b.coins * b.top.price),
        timesTypical: round(b.coins / typical, 1),
      }))
      .sort((a, b) => sign * (a.price - b.price));
    return { walls: found, coins: near.reduce((s, r) => s + r.coins, 0) };
  };
  const b = find(bids, -1),
    a = find(asks, 1);
  return {
    price: round(mid, mid >= 100 ? 1 : 4),
    withinPct: round((reach / mid) * 100, 2),
    stepSize: step,
    bidWalls: b.walls,
    askWalls: a.walls,
    restingBidCoins: Math.round(b.coins),
    restingAskCoins: Math.round(a.coins),
    bidShareOfResting: round(b.coins / (b.coins + a.coins), 2),
  };
}
export async function fetchBook(symbol: string, fetcher: Fetcher = fetch) {
  const { id } = inst(symbol);
  const [meta, book] = await Promise.all([
    okx(fetcher, `/public/instruments?instType=SWAP&instId=${id}`),
    okx(fetcher, `/market/books-full?instId=${id}&sz=5000`),
  ]);
  const contract = Number(meta[0]?.ctVal);
  if (!(contract > 0) || !book[0]) throw Error("source");
  return { market: id.replace("-SWAP", " perpetual") + " (OKX)", ...walls(book[0], contract) };
}

/** How the perpetual market is leaning: what longs pay shorts, how much is open, who is on which side. */
export function positioning(raw: {
  funding: any;
  open: any;
  history: string[][];
  ratio: string[][];
  taker: string[][];
}) {
  const rate = Number(raw.funding?.fundingRate),
    next = Number(raw.funding?.fundingTime),
    every = (Number(raw.funding?.nextFundingTime) - next) / HOUR || 8;
  const oi = Number(raw.open?.oiUsd);
  if (!Number.isFinite(rate) || !(oi > 0)) throw Error("source");
  // Newest first, one row an hour.
  const at = (rows: string[][], hoursAgo: number, col = 1) => Number(rows[hoursAgo]?.[col]);
  const was = at(raw.history, 24),
    now = at(raw.history, 0);
  const lastHour = raw.taker[1] ?? raw.taker[0];
  const sell = Number(lastHour?.[1]),
    buy = Number(lastHour?.[2]);
  return {
    fundingRatePct: round(rate * 100, 4),
    fundingEveryHours: every,
    fundingPaidBy: rate > 0 ? "longs pay shorts" : rate < 0 ? "shorts pay longs" : "nobody",
    fundingAnnualizedPct: round(rate * 100 * (24 / every) * 365, 1),
    openInterestUsd: Math.round(oi),
    ...(was > 0 && now > 0 ? { openInterestChange24hPct: round((now / was - 1) * 100, 1) } : {}),
    ...(at(raw.ratio, 0) > 0
      ? {
          longShortAccountRatio: at(raw.ratio, 0),
          ...(at(raw.ratio, 24) > 0 ? { longShortAccountRatio24hAgo: at(raw.ratio, 24) } : {}),
        }
      : {}),
    ...(buy > 0 && sell > 0 ? { takerBuyToSellLastHour: round(buy / sell, 2) } : {}),
  };
}
export async function fetchPositioning(symbol: string, fetcher: Fetcher = fetch) {
  const { coin, id } = inst(symbol);
  const [funding, open, history, ratio, taker] = await Promise.all([
    okx(fetcher, `/public/funding-rate?instId=${id}`),
    okx(fetcher, `/public/open-interest?instType=SWAP&instId=${id}`),
    okx(fetcher, `/rubik/stat/contracts/open-interest-volume?ccy=${coin}&period=1H`).catch(() => []),
    okx(fetcher, `/rubik/stat/contracts/long-short-account-ratio?ccy=${coin}&period=1H`).catch(() => []),
    okx(fetcher, `/rubik/stat/taker-volume?ccy=${coin}&instType=CONTRACTS&period=1H`).catch(() => []),
  ]);
  return {
    market: id.replace("-SWAP", " perpetual") + " (OKX)",
    ...positioning({ funding: funding[0], open: open[0], history, ratio, taker }),
  };
}

type Fill = { side: "long" | "short"; price: number; usd: number; at: number };
/** Liquidations that really happened: forced closes the exchange has filled, newest first. */
export function liquidated(fills: Fill[], price: number, now: number) {
  if (!fills.length) return { minutes: 0, count: 0, longsUsd: 0, shortsUsd: 0, largest: [] as Mark[] };
  const step = nice(price * 0.002);
  const sum = (side: "long" | "short") =>
    Math.round(fills.filter((f) => f.side === side).reduce((s, f) => s + f.usd, 0));
  const buckets = new Map<string, { side: "long" | "short"; price: number; usd: number }>();
  for (const f of fills) {
    const at = Math.floor(f.price / step) * step + step / 2,
      k = f.side + at;
    const b = buckets.get(k) ?? { side: f.side, price: at, usd: 0 };
    b.usd += f.usd;
    buckets.set(k, b);
  }
  return {
    minutes: Math.max(1, Math.round((now - Math.min(...fills.map((f) => f.at))) / 60000)),
    count: fills.length,
    longsUsd: sum("long"),
    shortsUsd: sum("short"),
    largest: [...buckets.values()]
      .sort((a, b) => b.usd - a.usd)
      .slice(0, 4)
      .map((b) => ({
        kind: b.side === "long" ? ("longs" as const) : ("shorts" as const),
        price: b.price,
        amount: Math.round(b.usd),
      })),
  };
}
/** Assumed for the estimate, since nobody outside the exchange sees real positions. */
export const LEVERAGE_MIX: [number, number][] = [
  [10, 0.4],
  [25, 0.35],
  [50, 0.25],
];
const MAINTENANCE = 0.004;
/**
 * An ESTIMATE of where open positions would be liquidated, the way public "liquidation maps" are made.
 * Each hour open interest grew, the growth is taken as new positions opened at that hour's price, half long
 * and half short, at the leverage mix above. A level the price has traded through since is gone.
 * `open` is newest first: [time, open interest in USD]. `bars` is newest first: [time, open, high, low, close].
 */
export function liquidationEstimate(open: string[][], bars: string[][], price: number) {
  const byHour = new Map(bars.map((b) => [Math.floor(Number(b[0]) / HOUR), b.map(Number)]));
  const times = bars.map((b) => Number(b[0]));
  const step = nice(price * 0.005);
  const zones = new Map<string, Mark>();
  let hours = 0;
  for (let i = 0; i < open.length - 1; i++) {
    const grown = Number(open[i][1]) - Number(open[i + 1][1]),
      bar = byHour.get(Math.floor(Number(open[i][0]) / HOUR));
    if (!bar) continue;
    hours++;
    if (!(grown > 0)) continue;
    const entry = (bar[2] + bar[3] + bar[4]) / 3;
    // The lowest low and highest high since those positions opened.
    const since = times.map((t, k) => (t > bar[0] ? bars[k].map(Number) : undefined)).filter(Boolean) as number[][];
    const low = Math.min(price, ...since.map((b) => b[3])),
      high = Math.max(price, ...since.map((b) => b[2]));
    for (const [leverage, share] of LEVERAGE_MIX) {
      const longs = entry * (1 - 1 / leverage + MAINTENANCE),
        shorts = entry * (1 + 1 / leverage - MAINTENANCE);
      for (const [kind, at, alive] of [
        ["longs", longs, low > longs],
        ["shorts", shorts, high < shorts],
      ] as const) {
        if (!alive || Math.abs(at / price - 1) > 0.08) continue;
        const mid = Math.floor(at / step) * step + step / 2,
          k = kind + mid;
        const z = zones.get(k) ?? { kind, price: mid, amount: 0 };
        z.amount += (grown / 2) * share;
        zones.set(k, z);
      }
    }
  }
  const top = (kind: Mark["kind"]) =>
    [...zones.values()]
      .filter((z) => z.kind === kind)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 3)
      .map((z) => ({ ...z, amount: Math.round(z.amount) }))
      .sort((a, b) => a.price - b.price);
  return { hoursOfData: hours, stepSize: step, longsBelow: top("longs"), shortsAbove: top("shorts") };
}
export async function fetchLiquidations(symbol: string, fetcher: Fetcher = fetch, now = Date.now()) {
  const { coin, id } = inst(symbol);
  const [meta, bars, open] = await Promise.all([
    okx(fetcher, `/public/instruments?instType=SWAP&instId=${id}`),
    okx(fetcher, `/market/candles?instId=${id}&bar=1H&limit=300`),
    okx(fetcher, `/rubik/stat/contracts/open-interest-volume?ccy=${coin}&period=1H`).catch(() => []),
  ]);
  const contract = Number(meta[0]?.ctVal),
    price = Number(bars[0]?.[4]);
  if (!(contract > 0) || !(price > 0)) throw Error("source");
  // Three pages of a hundred: the last hour or two on a busy market.
  const fills: Fill[] = [];
  let after = "";
  for (let page = 0; page < 3; page++) {
    const rows = await okx(
      fetcher,
      `/public/liquidation-orders?instType=SWAP&uly=${coin}-USDT&state=filled&limit=100${after && "&after=" + after}`,
    ).catch(() => []);
    const details: any[] = rows[0]?.details ?? [];
    for (const d of details) {
      const px = Number(d.bkPx),
        size = Number(d.sz) * contract;
      if (px > 0 && size > 0 && (d.posSide === "long" || d.posSide === "short"))
        fills.push({ side: d.posSide, price: px, usd: px * size, at: Number(d.ts) });
    }
    if (details.length < 100) break;
    after = String(details.at(-1).ts);
  }
  return {
    market: id.replace("-SWAP", " perpetual") + " (OKX)",
    price,
    happened: liquidated(fills, price, now),
    estimate: {
      note: "ESTIMATE, not real positions: open-interest growth each hour is assumed to be new positions, half long and half short, at 10x, 25x and 50x.",
      ...liquidationEstimate(open, bars, price),
    },
  };
}

export type Book = Awaited<ReturnType<typeof fetchBook>>;
export type Liquidations = Awaited<ReturnType<typeof fetchLiquidations>>;

/** A few readings from the chains themselves and from stablecoin supply. No exchange flows and no wallet labels. */
export async function fetchOnchain(fetcher: Fetcher = fetch) {
  const [stables, fees, pool, dex, mood] = await Promise.all([
    get(fetcher, "https://stablecoins.llama.fi/stablecoins?includePrices=false").catch(() => undefined),
    get(fetcher, "https://mempool.space/api/v1/fees/recommended").catch(() => undefined),
    get(fetcher, "https://mempool.space/api/mempool").catch(() => undefined),
    get(
      fetcher,
      "https://api.llama.fi/overview/dexs?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true",
    ).catch(() => undefined),
    get(fetcher, "https://api.alternative.me/fng/?limit=8").catch(() => undefined),
  ]);
  const out: Record<string, unknown> = {};
  const assets: any[] = stables?.peggedAssets ?? [];
  const usd = (a: any, k: string) => Number(a?.[k]?.peggedUSD) || 0;
  if (assets.length) {
    const total = (k: string) => assets.reduce((s, a) => s + usd(a, k), 0);
    const change = (now: number, was: number) => (was > 0 ? round((now / was - 1) * 100, 2) : undefined);
    const one = (symbol: string) => {
      const a = assets.find((x) => x.symbol === symbol);
      return (
        a && {
          supplyUsd: Math.round(usd(a, "circulating")),
          change7dPct: change(usd(a, "circulating"), usd(a, "circulatingPrevWeek")),
          change30dPct: change(usd(a, "circulating"), usd(a, "circulatingPrevMonth")),
        }
      );
    };
    out.stablecoins = {
      source: "DefiLlama",
      totalSupplyUsd: Math.round(total("circulating")),
      change7dPct: change(total("circulating"), total("circulatingPrevWeek")),
      change30dPct: change(total("circulating"), total("circulatingPrevMonth")),
      USDT: one("USDT"),
      USDC: one("USDC"),
    };
  }
  if (fees?.fastestFee > 0)
    out.bitcoinNetwork = {
      source: "mempool.space",
      feeNextBlockSatPerVbyte: fees.fastestFee,
      feeWithinAnHourSatPerVbyte: fees.hourFee,
      ...(pool?.count >= 0 ? { unconfirmedTransactions: pool.count } : {}),
    };
  if (dex?.total24h > 0)
    out.dexVolume = {
      source: "DefiLlama",
      last24hUsd: Math.round(dex.total24h),
      change1dPct: round(Number(dex.change_1d) || 0, 1),
      change7dPct: round(Number(dex.change_7d) || 0, 1),
    };
  const days: any[] = mood?.data ?? [];
  if (days[0]?.value)
    out.fearAndGreed = {
      source: "alternative.me (a sentiment index, not on-chain)",
      today: Number(days[0].value),
      label: String(days[0].value_classification),
      ...(days[7]?.value ? { aWeekAgo: Number(days[7].value) } : {}),
    };
  if (!Object.keys(out).length) throw Error("source");
  return { ...out, notAvailable: ["exchange inflows and outflows", "whale wallet movements", "miner balances"] };
}
