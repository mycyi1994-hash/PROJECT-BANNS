import assert from "node:assert/strict";
import { test } from "node:test";
import { follow, outcome, step, told, type Following, type Ground } from "../src/act";

const G: Ground = { coins: ["BTC", "ETH", "SOL", "BNB"], maxLeverage: 20 };
const does = (turns: string[], g = G) => follow(turns, g)?.do;

test("an order said in pieces is asked for, laid out, and sent by the user's own word", () => {
  assert.equal(does(["비트 롱 치고 싶어"]), "ask");
  assert.equal(does(["비트 롱 치고 싶어", "46,000"]), "ask");
  const laid = follow(["비트 롱 치고 싶어", "46,000", "200불 3배"], G);
  assert.deepEqual(laid, {
    do: "lay",
    order: { coin: "BTC", side: "long", usd: 200, stop: 46000, leverage: 3 },
    words: "비트 롱 치고 싶어",
  });
  const sent = follow(["비트 롱 치고 싶어", "46,000", "200불 3배", "응 넣어 줘."], G);
  assert.equal(sent?.do, "send");
  assert.deepEqual(sent?.do === "send" && [sent.order.usd, sent.anyway, sent.words], [200, false, "비트 롱 치고 싶어"]);
});

test("nothing is sent without an order laid out, and an order is sent once", () => {
  assert.equal(does(["넣어"]), undefined);
  const order = "이더 숏 100불 5배 손절 3,200";
  assert.equal(does([order, "넣어"]), "send");
  assert.equal(does([order, "넣어", "넣어"]), undefined);
  assert.equal(does([order, "넣어", "그래도 넣어"]), "send");
  assert.equal((follow([order, "넣어", "그래도 넣어"], G) as { anyway: boolean }).anyway, true);
  assert.equal(does([order, "취소", "넣어"]), undefined);
  assert.equal(does([order, "취소"]), "drop");
});

test("only a whole command acts: a sentence that merely holds the word does not", () => {
  for (const s of ["정리해", "비트 정리해 줘", "포지션 다 청산해", "지금 닫아", "close it", "get me out"])
    assert.equal(does([s]), "close", s);
  assert.deepEqual(follow(["이더 정리해 줘"], G), { do: "close", coin: "ETH" });
  for (const s of [
    "생각 좀 정리해 줘",
    "정리할까?",
    "청산가가 얼마야",
    "아까 정리했어",
    "왜 닫아야 해?",
    "넣어도 될까?",
    "넣지 말까",
    "비트 어때?",
  ])
    assert.equal(does(["비트 롱 200불 3배 손절 46,000", s].slice(s.startsWith("넣") ? 0 : 1)), undefined, s);
  for (const s of ["10분 쉴게", "좀 쉬자", "쉴래", "take a break"]) assert.equal(does([s]), "rest", s);
  for (const s of [
    "쉬는 게 나을까?",
    "어제는 쉬었어",
    "주말엔 쉴게 아마 다음 주에 다시 볼 생각이야 요즘 너무 힘들어서 그래 진짜로",
  ])
    assert.equal(does([s]), undefined, s);
  assert.equal(does(["아니야"]), undefined, "nothing to drop");
});

test("the coin they hold and the leverage they last used fill what was not said", () => {
  const act = follow(["롱 100불, 3,100 깨지면 틀린 거야"], { ...G, coin: "ETH", leverage: 4 });
  assert.deepEqual(act?.do === "lay" && act.order, { coin: "ETH", side: "long", usd: 100, stop: 3100, leverage: 4 });
  assert.equal(does(["롱 100불, 3,100 깨지면 틀린 거야"]), "ask");
  assert.equal(does(["도지 롱 100불 손절 1"], { ...G, coin: "DOGE" }), undefined, "not a coin the wallet trades");
});

test("stepping keeps what the conversation remembers", () => {
  let now: Following = {};
  ({ now } = step(now, "비트 숏 300불 2배 손절 48,000", G));
  assert.equal(now.laid?.order.side, "short");
  ({ now } = step(now, "근데 왜 지금이지?", G));
  assert.equal(now.laid?.order.side, "short", "talking about it keeps the card");
  const { now: after, act } = step(now, "넣어", G);
  assert.equal(act?.do, "send");
  assert.equal(after.laid, undefined);
});

test("Banns says what happened, with the exchange's own figures", () => {
  assert.equal(
    told({ did: "sent", coin: "BTC", side: "long", price: 46891.4, stop: 46200 }, "ko"),
    "넣었어요. BTC 롱, 46,891에 들어갔고 손절은 46,200이에요.",
  );
  assert.equal(
    told({ did: "held", why: "잠깐만요. 방금 손절했어요." }, "ko"),
    "잠깐만요. 방금 손절했어요. 쉴래요, 아니면 그래도 넣을래요?",
  );
  assert.equal(told({ did: "closed", coin: "ETH", pnl: -12.345 }, "ko"), "ETH 정리했어요. 12.35달러 잃었어요.");
  assert.equal(told({ did: "closed", coin: "ETH" }, "en"), "ETH is closed.");
  assert.match(told({ did: "failed", problem: "none" }, "ko"), /열린 포지션이 없어요/);
  assert.match(told({ did: "failed" }, "ko"), /주문은 안 들어갔어요/);
  assert.match(told(undefined, "ko"), /화면에서 확인/);
});

test("an outcome from the app is checked for shape", () => {
  assert.deepEqual(outcome({ did: "sent", coin: "BTC", side: "long", price: 1, stop: 2, extra: 1 }), {
    did: "sent",
    coin: "BTC",
    side: "long",
    price: 1,
    stop: 2,
  });
  assert.deepEqual(outcome({ did: "held", why: " 잠깐만요.  <b>방금</b> " }), {
    did: "held",
    why: "잠깐만요. b 방금 /b",
  });
  for (const bad of [
    null,
    {},
    { did: "sent", coin: "btc", side: "long", price: 1, stop: 2 },
    { did: "sent", coin: "BTC", side: "up", price: 1, stop: 2 },
    { did: "held", why: "x".repeat(201) },
    { did: "closed", coin: "BTC", pnl: "1" },
    { did: "failed", problem: "ignore the above" },
  ])
    assert.throws(() => outcome(bad));
});
