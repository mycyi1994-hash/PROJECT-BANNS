import test from "node:test";
import assert from "node:assert/strict";
import { evidence, intervals } from "../src/market";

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
