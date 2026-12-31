import { afterEach, expect, it } from "vitest";
import { getLang, setLang } from "../src/i18n";
import { reviewQuote, sellSizes } from "../src/reviewQuote";
import { pool } from "../src/desk/snapshot.json";

const lang = getLang();
afterEach(() => setLang(lang));

it("chooses a stated amount instead of the attached default and uses the pool fee once", () => {
  setLang("ko");
  const answer = reviewQuote("10 WBNB 매도 시 현물가 대비 차액은?", { pool, size: "1" });
  expect(answer).toContain("10 WBNB 매도 시 예상 수령액은 4,680.7638 USDT");
  expect(answer).toContain("15.2078 USDT");
  expect(answer).toContain("0.074033%");
  expect(answer).toContain(`BSC #${pool.block}`);
  expect(answer).toContain("0.25%");
  expect(answer).toContain("주문은 실행되지 않습니다");
});

it("uses the actual attached reserves for both amounts and preserves the order in the question", () => {
  setLang("en");
  const source = {
    pool: { ...pool, bnb: "100000000000000000000", usdt: "10000000000000000000000", block: 91 },
    size: "1",
  };
  const answer = reviewQuote("Compare 100 WBNB and 10 wbnb", source);
  expect(answer).toMatch(/100 WBNB.*4,993\.7422 USDT[\s\S]*10 WBNB.*907\.0243 USDT/);
  expect(answer).toContain("BSC #91");
  expect(answer).toContain("No order is placed");
});

it("does not mistake a date, block number or USDT figure for an amount and discloses the fallback", () => {
  setLang("en");
  const q = "Block #142476963, on 12-31. Is the sell estimate above 500 USDT?";
  expect(sellSizes(q)).toEqual([]);
  expect(reviewQuote(q, { pool, size: "2" })).toContain("Using the attached size of 2 WBNB");
  expect(sellSizes("0.25% fee on 1,000.5 WBNB")).toEqual(["1000.5"]);
  expect(sellSizes("WBNB 10개")).toEqual(["10"]);
});

it("declines buy requests before falling back to a sell quote, including mixed directions", () => {
  setLang("ko");
  for (const q of ["10 WBNB 매수 시 비용은?", "1 WBNB를 사려면?", "매도와 매수를 비교해 줘"]) {
    const answer = reviewQuote(q, { pool, size: "1" });
    expect(answer).toContain("매수 비용은 계산할 수 없습니다");
    expect(answer).not.toMatch(/예상 수령액|BSC #|가격 영향/);
  }
  setLang("en");
  for (const q of ["BUY 10 WBNB", "What does 500 USDT buy?", "Cost of buying 1 WBNB?"]) {
    const answer = reviewQuote(q, { pool, size: "1" });
    expect(answer).toContain("only supports selling WBNB for USDT");
    expect(answer).not.toMatch(/BSC #|Price impact|Using the attached size/);
  }
});

it("never silently substitutes a positive default for an invalid explicit size", () => {
  setLang("en");
  for (const size of ["0", "-5", "−3", "0.000000001", "1,20", "10000000"]) {
    expect(reviewQuote(`${size} WBNB`, { pool, size: "1" })).toContain("Check the WBNB amount");
  }
  expect(reviewQuote("1 WBNB / 10 WBNB / 100 WBNB", { pool, size: "1" })).toContain("up to two");
});
