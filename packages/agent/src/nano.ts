/**
 * Readings from NanoTrading's public data files (cdn.nanotradingclub.xyz), read the way its own web pages
 * read them: persistent walls across nine exchanges, the positions of large perp accounts and where those
 * positions are liquidated, whale positions on Hyperliquid, and on-chain series. Read-only. A file that is
 * missing, stale or of another shape gives nothing, never a guess.
 */
import type { Fetcher, Mark } from "./structure";

const CDN = "https://cdn.nanotradingclub.xyz/";
const kept = new Map<string, { at: number; body: Promise<any> }>();
/** One download of a file serves every conversation for `seconds`. */
function file(name: string, seconds: number, fetcher: Fetcher, now: number): Promise<any> {
  const had = kept.get(name);
  if (had && now - had.at < seconds * 1000) return had.body;
  const body = fetcher(CDN + name, { signal: AbortSignal.timeout(8000), redirect: "error" }).then((r) => {
    if (!r.ok) throw Error("source");
    return r.json();
  });
  kept.set(name, { at: now, body });
  body.catch(() => kept.delete(name));
  return body;
}
export const forgetNano = () => kept.clear();
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const fresh = (stamp: unknown, now: number, most: number) => {
  const at = Number(stamp) * (Number(stamp) > 1e11 ? 1 : 1000);
  const age = Math.round((now - at) / 1000);
  if (!(age >= -300 && age <= most)) throw Error("stale");
  return Math.max(0, age);
};

/** Walls that have stayed in the book for hours or days, graded by NanoTrading's wall radar. */
export async function nanoWalls(symbol: string, fetcher: Fetcher = fetch, now = Date.now()) {
  const j = await file("wall_radar.json", 60, fetcher, now);
  const ageSeconds = fresh(j?.ts, now, 1800);
  const s = j.syms?.[symbol];
  if (!s || !Array.isArray(s.walls)) throw Error("symbol");
  const walls = (s.walls as any[])
    .filter((w) => (w.side === "BID" || w.side === "ASK") && w.px > 0 && w.usd_now > 0)
    .sort((a, b) => Math.abs(a.dist_pct) - Math.abs(b.dist_pct))
    .slice(0, 6)
    .map((w) => ({
      side: w.side === "BID" ? ("bid" as const) : ("ask" as const),
      price: round(w.px, w.px >= 100 ? 1 : 5),
      distancePct: round(w.dist_pct, 2),
      usd: Math.round(w.usd_now),
      kind: String(w.type ?? "").toLowerCase(),
      grade: String(w.grade ?? ""),
      nanoConviction: Number(w.conviction) || 0,
      hoursInBook: round(Number(w.age_h) || 0, 1),
      timesTypical: round(Number(w.mult) || 0, 1),
      timesTested: Number(w.tested) || 0,
    }));
  return { source: "NanoTrading wall radar, nine exchanges combined", ageSeconds, price: Number(s.px), walls };
}

/** What large perp accounts on Hyperliquid and Lighter hold, and the prices at which those positions are liquidated. */
export async function nanoCohort(coin: string, fetcher: Fetcher = fetch, now = Date.now()) {
  const j = await file("perp_cohort.json", 120, fetcher, now);
  const ageSeconds = fresh(j?.t, now, 7200);
  const c = j.coins?.[coin];
  if (!c || !(c.mark > 0)) throw Error("symbol");
  const near = (rows: unknown, kind: "longs" | "shorts"): Mark[] =>
    (Array.isArray(rows) ? (rows as number[][]) : [])
      .filter(
        ([p, usd]) =>
          p > 0 && usd > 0 && Math.abs(p / c.mark - 1) <= 0.2 && (kind === "longs" ? p < c.mark : p > c.mark),
      )
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([p, usd]) => ({ kind, price: round(p, p >= 100 ? 0 : 4), amount: Math.round(usd) }))
      .sort((a, b) => a.price - b.price);
  return {
    source: "NanoTrading, large accounts on Hyperliquid and Lighter (real positions)",
    ageSeconds,
    price: c.mark,
    longsUsd: Math.round(c.L),
    shortsUsd: Math.round(c.S),
    longAccounts: c.nL,
    shortAccounts: c.nS,
    ...(c.eL > 0 ? { averageLongEntry: round(c.eL, 1) } : {}),
    ...(c.eS > 0 ? { averageShortEntry: round(c.eS, 1) } : {}),
    ...(c.d1?.L > 0 ? { aDayAgo: { longsUsd: Math.round(c.d1.L), shortsUsd: Math.round(c.d1.S) } } : {}),
    liquidatedBelow: near(c.liqL, "longs"),
    liquidatedAbove: near(c.liqS, "shorts"),
  };
}

/** The largest single positions on Hyperliquid. Addresses are left out: a label and the figures are enough. */
export async function nanoWhales(coin: string, fetcher: Fetcher = fetch, now = Date.now()) {
  const j = await file("hl_whales.json", 300, fetcher, now);
  const ageSeconds = fresh(j?.t, now, 6 * 3600 + 1800);
  const c = j.coins?.[coin];
  if (!c) throw Error("symbol");
  const top = (rows: unknown) =>
    (Array.isArray(rows) ? (rows as any[]) : [])
      .filter((p) => p?.v > 0)
      .sort((a, b) => b.v - a.v)
      .slice(0, 3)
      .map((p) => ({
        label: String(p.l ?? "").slice(0, 40),
        usd: Math.round(p.v),
        leverage: Number(p.lev) || undefined,
        entry: round(Number(p.ep), 1),
        ...(p.lp > 0 ? { liquidation: round(Number(p.lp), 1) } : {}),
        unrealizedUsd: Math.round(Number(p.u) || 0),
      }));
  return {
    source: "NanoTrading, Hyperliquid positions above $1M (via Nansen)",
    ageSeconds,
    longs: { accounts: c.n_long, usd: Math.round(c.usd_long), largest: top(c.long) },
    shorts: { accounts: c.n_short, usd: Math.round(c.usd_short), largest: top(c.short) },
  };
}

/** Daily on-chain series for Bitcoin and Ethereum: MVRV and active addresses. */
export async function nanoOnchain(fetcher: Fetcher = fetch, now = Date.now()) {
  const j = await file("onchain_live.json", 1800, fetcher, now);
  fresh(j?.ts, now, 3 * 86400);
  const one = (c: any) => {
    const t: string[] = c?.t ?? [],
      last = t.length - 1;
    if (last < 40) return undefined;
    const at = (xs: unknown, back = 0) => Number((xs as number[])?.[last - back]);
    const mean = (xs: unknown, from: number, days: number) => {
      const v = ((xs as number[]) ?? []).slice(last - from - days + 1, last - from + 1).filter((x) => x > 0);
      return v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN;
    };
    const a7 = mean(c.active, 0, 7),
      a30 = mean(c.active, 7, 30);
    return {
      day: t[last],
      ...(at(c.mvrv) > 0
        ? { mvrv: round(at(c.mvrv), 3), mvrv30dAgo: round(at(c.mvrv, 30), 3), realizedCapUsd: Math.round(at(c.rcap)) }
        : {}),
      ...(a7 > 0 && a30 > 0
        ? { activeAddresses7dAverage: Math.round(a7), changeFromPrior30dPct: round((a7 / a30 - 1) * 100, 1) }
        : {}),
    };
  };
  const out = { source: "NanoTrading on-chain series", bitcoin: one(j.data?.btc), ethereum: one(j.data?.eth) };
  if (!out.bitcoin && !out.ethereum) throw Error("source");
  return out;
}
