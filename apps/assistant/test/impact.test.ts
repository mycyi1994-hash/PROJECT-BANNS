import { it, expect } from "vitest";
import { compareTopic } from "../src/desk/impact";
import { estimate } from "../src/desk/bsc";
import snap from "../src/desk/snapshot.json";
it("uses both explicit sizes and preserves direction and block", () => {
  const pair = compareTopic(snap.pool, "10 WBNB와 100 WBNB의 영향은?")!;
  expect(pair.a.impact).toBe(estimate(snap.pool, "10")?.impact);
  expect(pair.b.impact).toBe(estimate(snap.pool, "100")?.impact);
  expect(pair.delta).toBeGreaterThan(0);
  expect(pair.avgChange).toBeLessThan(0);
  expect(compareTopic(snap.pool, "#14000 100 WBNB vs 10 wbnb")?.delta).toBe(-pair.delta);
  expect(compareTopic(snap.pool, "1.2 WBNB vs 0.5 WBNB")?.a.size).toBe("1.2");
});
it("does not turn missing, ambiguous or invalid quantities into a comparison", () => {
  for (const s of [
    "10 WBNB",
    "2 USDT and 50 WBNB",
    "0 WBNB 100 WBNB",
    "-5 WBNB 10 WBNB",
    "1,100 WBNB 2 WBNB",
    "1 WBNB 1.0 WBNB",
    "1 WBNB 2 WBNB 3 WBNB",
  ])
    expect(compareTopic(snap.pool, s)).toBeUndefined();
});
