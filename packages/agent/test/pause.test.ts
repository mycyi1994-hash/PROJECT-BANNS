import { test } from "node:test";
import assert from "node:assert/strict";
import { pause } from "../src/pause";
import { walletLines, walletPosition, walletView } from "../src/walletview";
import { positionSpeech, unsupported } from "../src/numbers";
import type { ClosedTrade } from "../src/habits";

const NOW = 1_800_000_000_000,
  MIN = 60_000;
/** Opened and closed so many minutes ago. */
const trade = (opened: number, closed: number, pnl: number, entry = 100, size = 5): ClosedTrade => ({
  symbol: "BTCUSDT",
  side: "long",
  openedAt: NOW - opened * MIN,
  closedAt: NOW - closed * MIN,
  entry,
  exit: entry,
  size,
  pnl,
});
const calm = { notional: 500, words: "종가 확인하고 들어감" };

test("a calm order goes straight through", () => {
  assert.equal(pause(calm, [], NOW), undefined);
  assert.equal(pause(calm, [trade(50, 40, 12)], NOW), undefined);
  assert.equal(pause(calm, [trade(90, 31, -12)], NOW), undefined, "half an hour has passed");
  assert.equal(pause({ notional: 500, words: "" }, [trade(20, 2, 3)], NOW), undefined, "a win is not a reason");
});

test("right after a loss it says when, and what happened the other times", () => {
  assert.deepEqual(pause(calm, [trade(20, 3, -12)], NOW)?.title.ko, "손절한 지 3분 됐어요.");
  assert.equal(pause(calm, [trade(20, 3, -12)], NOW)?.line, undefined, "one loss is not a pattern");
  assert.equal(pause(calm, [trade(20, 0, -12)], NOW)?.title.ko, "방금 손절했어요.");
  const spiral = [trade(500, 490, -5), trade(485, 470, -5), trade(465, 450, -5), trade(20, 3, -5)];
  assert.equal(pause(calm, spiral, NOW)?.line?.ko, "이럴 때 들어간 두 번, 모두 잃었어요");
  spiral.push(trade(448, 440, 9));
  assert.equal(pause(calm, spiral, NOW)?.line?.ko, "이럴 때 들어간 세 번 중 두 번 잃었어요");
  spiral.push(trade(900, 890, -5), trade(885, 880, 9), trade(800, 790, -5), trade(785, 780, 9));
  assert.equal(pause(calm, spiral, NOW)?.line, undefined, "mostly wins: nothing to hold against them");
});

test("their own words, a string of orders and a jump in size", () => {
  assert.equal(pause({ notional: 500, words: "놓칠까 봐" }, [], NOW)?.title.ko, "“놓칠까 봐”\n이렇게 쓰셨어요.");
  assert.equal(pause({ notional: 500, words: "열받아서 두 배로" }, [], NOW)?.reason, "words");
  assert.equal(pause({ notional: 500, words: "waited for the close" }, [], NOW), undefined);
  assert.equal(pause({ notional: 500, words: "fomo" }, [], NOW)?.reason, "words");
  const busy = [50, 40, 30, 20].map((m) => trade(m, m - 5, 2));
  assert.equal(pause(calm, busy, NOW)?.title.ko, "한 시간에 다섯 번째예요.");
  const usual = [trade(900, 800, 4), trade(700, 600, 4), trade(500, 400, -4)];
  assert.equal(pause({ notional: 1600, words: "" }, usual, NOW)?.title.ko, "평소보다 3배 커요.");
  assert.equal(pause({ notional: 900, words: "" }, usual, NOW), undefined);
});

test("the wallet the app describes is checked, and says no figures of its own", () => {
  const raw = {
    holdings: [
      { coin: "BTC", side: "long", size: 0.012, entry: 46957, mark: 47200, leverage: 3, pnl: 2.916, stop: 46060 },
      { coin: "ETH", side: "short", size: 1, entry: 2000, mark: 1990, leverage: 2, pnl: 10 },
    ],
    trades: [{ ...trade(20, 3, -12), words: "놓칠까 <b>봐" }],
    held: { coin: "SOL", side: "short", why: "잠깐만요. 손절한 지 3분 됐어요.", words: "만회" },
  };
  const w = walletView(raw, NOW)!;
  const p = walletPosition(w);
  assert.ok(p.status === "ok" && p.unrealizedPnl === 2.92 && p.liquidation === undefined);
  const spoken = positionSpeech(p, "ko");
  assert.ok(!/청산/.test(spoken) && spoken.includes("손절"), spoken);
  assert.deepEqual(unsupported(spoken, [JSON.stringify(p)]), []);
  const lines = walletLines(w).join("\n");
  assert.ok(lines.includes("놓칠까 b 봐") || !/[<>]/.test(lines), "nothing in it can close a tag");
  assert.ok(lines.includes("SOL, short") && lines.includes("ETH, short") && !lines.includes("46957"));
  const laid = walletLines(walletView({ holdings: [], trades: [], laid: { coin: "BTC", side: "long" } }, NOW)!).join(
    "\n",
  );
  assert.ok(laid.includes("as a card") && laid.includes("BTC, long"));
  assert.equal(walletView(undefined, NOW), undefined);
  for (const broken of [
    7,
    {},
    { ...raw, holdings: [{ ...raw.holdings[0], size: "1" }] },
    { ...raw, trades: Array(41).fill(raw.trades[0]) },
    { ...raw, held: { ...raw.held, coin: "</wallet>" } },
    { ...raw, held: { ...raw.held, why: "x".repeat(201) } },
  ])
    assert.throws(() => walletView(broken, NOW), /wallet/);
  assert.deepEqual(walletPosition(walletView({ holdings: [], trades: [] }, NOW)!), { status: "closed" });
});
