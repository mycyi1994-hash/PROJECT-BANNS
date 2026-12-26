import test from "node:test";
import assert from "node:assert/strict";
import { chartAsk, evidence, intervals, packCharts, unpackCharts } from "../src/market";

const hour = intervals["1h"];
const raw = Array.from({ length: 22 }, (_, i) => [i * hour, "10", "12", "8", "11", "50", (i + 1) * hour - 1]);
const snapshot = (rows: unknown) => evidence("ETHUSDT", "1h", rows, 21 * hour + 500);
test("only closed bars count, a wick alone does not establish a breakout", () => {
  const rows = structuredClone(raw);
  rows[21][2] = "500";
  rows[20][2] = "14";
  rows[20][5] = "75";
  const { facts, bars } = snapshot(rows);
  assert.equal(bars.length, 21);
  assert.equal(facts.high, 14);
  assert.equal(facts.range, "inside");
  assert.equal(facts.rejectedHigh, true);
  assert.equal(facts.volumeVs20Average, 1.5);
  rows[20][4] = "13";
  assert.equal(snapshot(rows).facts.range, "above");
});
test("rejects stale, missing, corrupt and unordered market data", () => {
  assert.throws(() => snapshot(raw.slice(0, 20)));
  assert.throws(() => snapshot(raw.slice().reverse()));
  assert.throws(() => snapshot(raw.filter((_, i) => i !== 5)));
  const broken = structuredClone(raw);
  broken[3][1] = "NaN";
  assert.throws(() => snapshot(broken));
  assert.throws(() => evidence("ETHUSDT", "1h", raw, 25 * hour));
});

test("the candle still being drawn is shown but never counted", () => {
  const { bars, open, facts } = snapshot(raw);
  assert.equal(open?.at, 21 * hour);
  assert.ok(!bars.some((b) => b.at === open?.at));
  assert.equal(facts.closedAt, new Date(21 * hour).toISOString());
});
test("asking to see a chart is understood; talking about charts is not", () => {
  const is = (text: string, symbol: string, interval: string) =>
    assert.deepEqual(chartAsk(text), { symbol: symbol + "USDT", interval }, text);
  is("btc 차트", "BTC", "4h");
  is("차트를 보여달라고", "BTC", "4h");
  is("이더 일봉 보여줘", "ETH", "1d");
  is("솔라나 15분봉 차트 띄워줘", "SOL", "15m");
  is("비트코인 1시간봉 차트", "BTC", "1h");
  is("show me the ETH 4h chart", "ETH", "4h");
  for (const text of [
    "요즘 혼자 차트만 보니까 좀 지친다",
    "일봉 종가 보고 들어가려고",
    "차트 볼 줄도 모르는데 왜 이걸 하고 있을까",
    "안녕",
    "거래량 터지면서 저항 뚫었어. 무조건 가는 거 아니야?",
  ])
    assert.equal(chartAsk(text), undefined, text);
});
test("a chart is kept inside the message and taken out again whole", () => {
  const charts = [
    { symbol: "BTCUSDT", interval: "4h" as const, level: 48000 },
    { symbol: "ETHUSDT", interval: "1d" as const },
  ];
  assert.deepEqual(unpackCharts(packCharts("쉬고 있어요.", charts)), { text: "쉬고 있어요.", charts });
  assert.deepEqual(unpackCharts("[[chart:BTC:9h]] 네"), { text: "[[chart:BTC:9h]] 네", charts: [] });
});
