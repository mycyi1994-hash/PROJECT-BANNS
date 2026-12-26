import assert from "node:assert/strict";
import { test } from "node:test";
import { liquidated, liquidationEstimate, nice, positioning, walls } from "../src/structure";
import { nanoCohort, nanoOnchain, nanoWalls, nanoWhales, forgetNano } from "../src/nano";
import { readBook, readLiquidations, readOnchain } from "../src/readings";
import { packCharts, structureAsk, unpackCharts } from "../src/market";

const NOW = 1_798_278_000_000;
/** A book around 50,000: one contract is 0.01 coin, a hundred contracts on every tenth dollar, and two big orders. */
function book() {
  const bids: string[][] = [],
    asks: string[][] = [];
  for (let i = 1; i <= 700; i++) {
    bids.push([String(50000 - i), i === 320 ? "50000" : "100"]);
    asks.push([String(50000 + i), i === 150 ? "30000" : "100"]);
  }
  return { bids, asks };
}

test("a wall is a price step holding far more than the typical step, named by its largest order", () => {
  const b = walls(book(), 0.01);
  assert.equal(b.stepSize, 50);
  assert.equal(nice(49), 50);
  assert.deepEqual(
    b.bidWalls.map((w) => [w.price, w.coins]),
    [[49680, 549]],
  );
  assert.deepEqual(
    b.askWalls.map((w) => [w.price, w.coins]),
    [[50150, 349]],
  );
  assert.equal(b.withinPct, 1.4);
  assert.ok(b.bidShareOfResting > 0.5 && b.bidWalls[0].timesTypical > 10);
  assert.throws(() => walls({ bids: [["1", "1"]], asks: [["2", "1"]] }, 1));
});

test("positioning says who pays funding and how open interest and the crowd have moved", () => {
  const hours = (now: number, was: number) =>
    Array.from({ length: 30 }, (_, i) => [String(NOW - i * 3600_000), String(i >= 24 ? was : now), "1"]);
  const p = positioning({
    funding: { fundingRate: "0.0003", fundingTime: "1000", nextFundingTime: String(1000 + 8 * 3600_000) },
    open: { oiUsd: "1700000000.4" },
    history: hours(1_650_000_000, 1_500_000_000),
    ratio: hours(1.8, 1.2),
    taker: [
      ["0", "1", "1"],
      ["0", "80", "100"],
    ],
  });
  assert.deepEqual(p, {
    fundingRatePct: 0.03,
    fundingEveryHours: 8,
    fundingPaidBy: "longs pay shorts",
    fundingAnnualizedPct: 32.9,
    openInterestUsd: 1700000000,
    openInterestChange24hPct: 10,
    longShortAccountRatio: 1.8,
    longShortAccountRatio24hAgo: 1.2,
    takerBuyToSellLastHour: 1.25,
  });
  assert.throws(() => positioning({ funding: {}, open: {}, history: [], ratio: [], taker: [] }));
});

test("real liquidations are summed by side and by price; none is not made up", () => {
  const fills = [
    { side: "long" as const, price: 49010, usd: 300_000, at: NOW - 60 * 60_000 },
    { side: "long" as const, price: 49040, usd: 200_000, at: NOW - 30 * 60_000 },
    { side: "short" as const, price: 50310, usd: 900_000, at: NOW - 5 * 60_000 },
  ];
  const l = liquidated(fills, 50000, NOW);
  assert.deepEqual([l.minutes, l.count, l.longsUsd, l.shortsUsd], [60, 3, 500_000, 900_000]);
  assert.deepEqual(l.largest[0], { kind: "shorts", price: 50350, amount: 900_000 });
  assert.deepEqual(l.largest[1], { kind: "longs", price: 49050, amount: 500_000 });
  assert.deepEqual(liquidated([], 50000, NOW), { minutes: 0, count: 0, longsUsd: 0, shortsUsd: 0, largest: [] });
});

test("the estimate puts new open interest at that hour's price, and drops levels the price has since crossed", () => {
  // Open interest grew by $100M three hours ago at 50,000; the price then dipped to 48,500 and is back at 50,000.
  const h = 3600_000;
  const bars = [
    [NOW, 50000, 50050, 49950, 50000],
    [NOW - h, 49000, 50000, 48500, 50000],
    [NOW - 2 * h, 50000, 50020, 49000, 49000],
    [NOW - 3 * h, 50000, 50000, 50000, 50000],
    [NOW - 4 * h, 50000, 50000, 50000, 50000],
  ].map((r) => r.map(String));
  const open = [NOW, NOW - h, NOW - 2 * h, NOW - 3 * h, NOW - 4 * h].map((t, i) => [
    String(t),
    String(i <= 3 ? 1_100_000_000 : 1_000_000_000),
  ]);
  const e = liquidationEstimate(open, bars, 50000);
  // Longs at 50x are liquidated near 49,200: the dip went through it, so it is gone. 25x (48,200) is still there.
  // 10x is more than eight percent away on either side and is left off the map.
  assert.deepEqual(
    e.longsBelow.map((z) => [z.price, z.amount]),
    [[48250, 17_500_000]],
  );
  assert.deepEqual(
    e.shortsAbove.map((z) => [z.price, z.amount]),
    [
      [50750, 12_500_000],
      [51750, 17_500_000],
    ],
  );
});

const FILES: Record<string, unknown> = {
  "wall_radar.json": {
    ts: NOW / 1000 - 100,
    syms: {
      BTCUSDT: {
        px: 50000,
        walls: [
          {
            px: 44000,
            side: "BID",
            dist_pct: -12,
            type: "ICEBERG",
            grade: "A",
            conviction: 72,
            usd_now: 17_000_000,
            mult: 21.6,
            age_h: 513.5,
            tested: 7,
            hold_prob: 0.6,
          },
          {
            px: 52500,
            side: "ASK",
            dist_pct: 5,
            type: "PARKING",
            grade: "B",
            conviction: 61,
            usd_now: 23_000_000,
            mult: 29.1,
            age_h: 39.7,
            tested: 0,
          },
        ],
      },
    },
  },
  "perp_cohort.json": {
    t: NOW / 1000 - 300,
    coins: {
      BTC: {
        L: 396_000_000,
        S: 569_000_000,
        nL: 63,
        nS: 90,
        mark: 50000,
        eL: 50443.2,
        eS: 54228.9,
        d1: { L: 369_000_000, S: 560_000_000 },
        liqL: [
          [0, 9e6],
          [30000, 5e7],
          [46000, 2e7],
          [48000, 1e7],
        ],
        liqS: [
          [50600, 1.9e7],
          [62000, 8e7],
        ],
      },
    },
  },
  "hl_whales.json": {
    t: NOW / 1000 - 400,
    coins: {
      BTC: {
        n_long: 162,
        n_short: 157,
        usd_long: 8.4e8,
        usd_short: 1.0e9,
        long: [{ a: "0xabc", l: "HL Perps Whale", v: 7.2e7, lev: 20, ep: 42926.3, lp: 34156.88, u: 8.8e6 }],
        short: [],
      },
    },
  },
  "onchain_live.json": {
    ts: NOW - 3600_000,
    data: {
      btc: {
        t: Array.from({ length: 60 }, (_, i) => "d" + i),
        mvrv: Array.from({ length: 60 }, (_, i) => (i < 30 ? 1.2 : 1.0)),
        rcap: Array(60).fill(9.9e11),
        active: Array.from({ length: 60 }, (_, i) => (i >= 53 ? 500_000 : 600_000)),
      },
    },
  },
};
const cdn = (async (url: string) => {
  const name = String(url).split("/").pop()!;
  return name in FILES ? Response.json(FILES[name]) : new Response("", { status: 404 });
}) as typeof fetch;

test("NanoTrading's files are read as they are: walls, large accounts, whales, on-chain", async () => {
  forgetNano();
  const w = await nanoWalls("BTCUSDT", cdn, NOW);
  assert.deepEqual(w.walls[0], {
    side: "ask",
    price: 52500,
    distancePct: 5,
    usd: 23_000_000,
    kind: "parking",
    grade: "B",
    nanoConviction: 61,
    hoursInBook: 39.7,
    timesTypical: 29.1,
    timesTested: 0,
  });
  assert.ok(!JSON.stringify(w).includes("hold"), "no probability of holding is passed on");
  const c = await nanoCohort("BTC", cdn, NOW);
  assert.deepEqual(c.liquidatedBelow, [
    { kind: "longs", price: 46000, amount: 20_000_000 },
    { kind: "longs", price: 48000, amount: 10_000_000 },
  ]);
  assert.deepEqual(c.liquidatedAbove, [{ kind: "shorts", price: 50600, amount: 19_000_000 }]);
  const h = await nanoWhales("BTC", cdn, NOW);
  assert.deepEqual(h.longs.largest[0], {
    label: "HL Perps Whale",
    usd: 72_000_000,
    leverage: 20,
    entry: 42926.3,
    liquidation: 34156.9,
    unrealizedUsd: 8_800_000,
  });
  assert.ok(!JSON.stringify(h).includes("0xabc"), "no wallet address is passed on");
  const o = await nanoOnchain(cdn, NOW);
  assert.deepEqual(o.bitcoin, {
    day: "d59",
    mvrv: 1,
    mvrv30dAgo: 1.2,
    realizedCapUsd: 990_000_000_000,
    activeAddresses7dAverage: 500_000,
    changeFromPrior30dPct: -16.7,
  });
  await assert.rejects(nanoWalls("DOGEUSDT", cdn, NOW));
  // A file that stopped being written is not read as now.
  forgetNano();
  await assert.rejects(nanoWalls("BTCUSDT", cdn, NOW + 3 * 3600_000), /stale/);
});

test("a reading is put together from the sources that answer, and fails when none does", async () => {
  forgetNano();
  const b = await readBook("BTCUSDT", cdn, NOW);
  assert.equal(b.origin, "NanoTrading");
  assert.deepEqual(b.marks, [{ kind: "ask", price: 52500, amount: 23_000_000 }]);
  assert.equal(b.interval, "4h");
  const l = await readLiquidations("BTCUSDT", cdn, NOW);
  assert.equal(
    (l.data as { drawnOnTheirChart: string }).drawnOnTheirChart,
    "the real large positions and the estimate",
  );
  // Real positions come before estimated zones, two a side.
  assert.deepEqual(l.marks, [
    { kind: "shorts", price: 50600, amount: 19_000_000 },
    { kind: "longs", price: 46000, amount: 20_000_000 },
    { kind: "longs", price: 48000, amount: 10_000_000 },
  ]);
  const o = await readOnchain(cdn, NOW);
  assert.deepEqual((o.data as { notAvailable: string[] }).notAvailable, [
    "exchange inflows and outflows",
    "miner balances",
  ]);
  forgetNano();
  const dead = (async () => new Response("", { status: 500 })) as typeof fetch;
  await assert.rejects(readBook("BTCUSDT", dead, NOW));
  await assert.rejects(readOnchain(dead, NOW));
});

test("a sentence says which reading it asks for, and a chart keeps what was drawn on it", () => {
  assert.deepEqual(structureAsk("비트 매수매도벽이랑 청산맵 가져와봐"), {
    symbol: "BTCUSDT",
    wants: ["book", "liquidations"],
  });
  assert.deepEqual(structureAsk("온체인적 특이사항은?"), { symbol: "BTCUSDT", wants: ["onchain"] });
  assert.deepEqual(structureAsk("이더 펀딩비 어때"), { symbol: "ETHUSDT", wants: ["positioning"] });
  assert.deepEqual(structureAsk("고래들은 뭐 하고 있어?"), { symbol: "BTCUSDT", wants: ["whales"] });
  assert.equal(structureAsk("오늘 좀 지친다"), undefined);
  const charts = [
    {
      symbol: "BTCUSDT",
      interval: "4h" as const,
      levels: [
        { kind: "bid" as const, price: 49050.5, amount: 6_500_000 },
        { kind: "shorts" as const, price: 51250, amount: 59_004_735 },
      ],
    },
  ];
  const packed = packCharts("벽은 여기예요.", charts);
  assert.deepEqual(unpackCharts(packed), { text: "벽은 여기예요.", charts });
  assert.deepEqual(unpackCharts(packCharts("x", [{ symbol: "ETHUSDT", interval: "1h", level: 1500 }])).charts, [
    { symbol: "ETHUSDT", interval: "1h", level: 1500 },
  ]);
});
