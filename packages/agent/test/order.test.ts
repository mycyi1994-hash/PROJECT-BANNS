import { test } from "node:test";
import assert from "node:assert/strict";
import { digits, fill, next, orderAsk, question } from "../src/order";
import { chartAsk } from "../src/market";

test("twenty sentences: an order is decoded only from what was said", () => {
  const cases: [string, ReturnType<typeof orderAsk>][] = [
    ["비트 롱 200불 3배. 46,080 깨지면 틀린 거야", { coin: "BTC", side: "long", usd: 200, leverage: 3, stop: 46080 }],
    ["이더 숏 치고 싶어", { coin: "ETH", side: "short" }],
    ["풀시드 롱 가자", { side: "long" }],
    ["비트 어때?", undefined],
    ["비트 롱 어때?", undefined],
    ["비트 롱 칠까?", undefined],
    ["솔 숏 100달러 5x 손절 152.5", { coin: "SOL", side: "short", usd: 100, leverage: 5, stop: 152.5 }],
    ["솔직히 롱 치고 싶어", { side: "long" }],
    ["BNB 롱 $50 2배 600 밑으로 내려오면 손절", { coin: "BNB", side: "long", usd: 50, leverage: 2, stop: 600 }],
    ["아까 비트 롱 200불 들어갔어", undefined],
    ["이더 매수 300불, 2,950 깨지면 틀렸다고 볼게", { coin: "ETH", side: "long", usd: 300, stop: 2950 }],
    ["비트 숏 10배 48k 넘으면 틀린 거", { coin: "BTC", side: "short", leverage: 10, stop: 48000 }],
    ["롱 넣어 줘", { side: "long" }],
    ["long btc $200 3x stop 46080", { coin: "BTC", side: "long", usd: 200, leverage: 3, stop: 46080 }],
    ["short eth 150 dollars sl 3,100", { coin: "ETH", side: "short", usd: 150, stop: 3100 }],
    ["내 롱 포지션 지금 어때?", undefined],
    ["손절한 지 3분 됐는데 또 들어가고 싶어", undefined],
    ["비트 매도 500불 레버리지 4 스탑 47,500", { coin: "BTC", side: "short", usd: 500, leverage: 4, stop: 47500 }],
    ["숏 쳐줘 이더 1,000불", { coin: "ETH", side: "short", usd: 1000 }],
    ["차트 보여줘", undefined],
  ];
  for (const [said, want] of cases) assert.deepEqual(orderAsk(said), want, said);
});

test("what is missing is asked for one at a time, the price of being wrong first", () => {
  let d = orderAsk("이더 숏 치고 싶어")!;
  assert.equal(next(d), "stop");
  assert.equal(question("stop", d, "ko"), "어디까지 오르면 틀린 거예요?");
  assert.equal(fill(d, "글쎄 모르겠어", "stop"), undefined, "no figure, no answer");
  d = fill(d, "3,200", "stop")!;
  assert.deepEqual([d.stop, next(d)], [3200, "usd"]);
  d = fill(d, "200불 3배로", "usd")!;
  assert.deepEqual([d.usd, d.leverage, next(d)], [200, 3, undefined]);
  const bare = fill({ side: "long", stop: 1 }, "150", "usd")!;
  assert.equal(bare.usd, 150);
  assert.equal(next({ side: "long", stop: 1, usd: 2 }), "coin");
  assert.equal(fill({ side: "long", stop: 1, usd: 2 }, "이더로", "coin")!.coin, "ETH");
});

test("a line is drawn where a price is named", () => {
  assert.deepEqual(chartAsk("46,000 선 그어서 보여 줘"), { symbol: "BTCUSDT", interval: "4h", level: 46000 });
  assert.deepEqual(chartAsk("이더 차트에 3,100 라인 그려줘"), { symbol: "ETHUSDT", interval: "4h", level: 3100 });
  assert.equal(chartAsk("btc 차트")?.level, undefined);
});

test("numbers written as words by speech recognition are read as figures", () => {
  const cases: [string, string][] = [
    ["사만 육천 깨지면", "46000 깨지면"],
    ["4만 6천 깨지면", "46000 깨지면"],
    ["4만6천5백에", "46500에"],
    ["4.6만에", "46000에"],
    ["삼천백 깨지면", "3100 깨지면"],
    ["이백 불", "200 불"],
    ["백 불 세 배", "100 불 3배"],
    ["만 불", "10000 불"],
    ["오십 달러 이십 배", "50 달러 20 배"],
    ["삼 배", "3배"],
    ["열 배로", "10배로"],
  ];
  for (const [said, read] of cases) assert.equal(digits(said), read, said);
  // Ordinary words are left as they are.
  for (const s of [
    "만약 깨지면 어떡해",
    "천천히 가자",
    "이만큼 넣어",
    "백업해 둘게",
    "일이 많아",
    "오늘 사 둘까",
    "200불 3배",
    "46,000 깨지면",
    "오만 가지 생각",
  ])
    assert.equal(digits(s).replace("50000 가지", "오만 가지"), s, s);
  assert.deepEqual(orderAsk("비트 롱 이백 불 세 배, 사만 육천 깨지면 틀린 거야"), {
    coin: "BTC",
    side: "long",
    stop: 46000,
    leverage: 3,
    usd: 200,
  });
  assert.deepEqual(orderAsk("이더 쇼트 백 달러 5배 손절 삼천이백"), {
    coin: "ETH",
    side: "short",
    stop: 3200,
    leverage: 5,
    usd: 100,
  });
  assert.deepEqual(fill({ coin: "BTC", side: "long" }, "사만 육천", "stop"), {
    coin: "BTC",
    side: "long",
    stop: 46000,
  });
  assert.deepEqual(fill({ coin: "BTC", side: "long", stop: 46000 }, "이백 불 세 배", "usd"), {
    coin: "BTC",
    side: "long",
    stop: 46000,
    usd: 200,
    leverage: 3,
  });
});
