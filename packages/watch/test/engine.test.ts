import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acknowledge,
  recordAttempt,
  distance,
  distanceText,
  initial,
  latest,
  learn,
  nextKst,
  observe,
  review,
  start,
  stop,
  summarize,
  type Effect,
  type Observation,
  type Snapshot,
} from "../src/engine";
import {
  acknowledges,
  answer,
  answersTalk,
  band,
  classify,
  closing,
  holding,
  opening,
  parseDraft,
  shift,
  sinceAlert,
  talkNext,
  talkPending,
  talkStart,
  watchPrompt,
  weighs,
  explains,
} from "../src/voice";
import { DEMO_MARK, change, create, demoLiq, metrics, rebase, stepDemo, exportResults } from "../src/session";

const base = Date.parse("2026-12-14T14:40:00Z");
const rule = { threshold: 3, delay: 15, arm: "dialog", lang: "ko", until: base + 8 * 3600000 } as const;
const sample = (t: number, liq = 98000, mark = 100000, side: Snapshot["side"] = "LONG"): Snapshot => ({
  at: base + t * 1000,
  liq,
  mark,
  side,
});
function rig(threshold = 3) {
  const s = initial("demo", base);
  start(s, { ...rule, threshold }, base);
  const events: Effect[] = [];
  const at = (t: number, input: Observation = sample(t), confirm = true) => {
    const e = observe(s, input, base + t * 1000, confirm);
    events.push(...e);
    return e;
  };
  const wait = () => {
    for (const t of [0, 5, 10]) at(t);
  };
  const calls = () => events.filter((x) => x === "dial").length;
  return { s, events, at, wait, calls };
}

test("01 flat mark with a changed liquidation estimate triggers only after 15s and fresh confirmation", () => {
  const { s, at, wait, calls } = rig();
  at(0, sample(0, 94000));
  wait();
  assert.deepEqual(at(15, undefined, false), ["recheck"]);
  assert.equal(calls(), 0);
  at(15);
  assert.equal(calls(), 1);
  assert.equal(latest(s)?.before?.liq, 94000);
});
test("02 same mark, other account remains quiet", () => {
  const { at, events } = rig();
  for (let i = 0; i < 100; i++) at(i, sample(i, 94000));
  assert.deepEqual(events, []);
});
test("03 recovery on the last read cancels", () => {
  const { s, at, wait, calls } = rig();
  wait();
  at(15, undefined, false);
  at(15, sample(15, 95500));
  assert.equal(s.logs[0].kind, "canceled");
  assert.equal(calls(), 0);
});
test("04 user limit is evaluated before rounding", () => {
  const { at, wait, calls } = rig(1.9999);
  wait();
  at(15);
  assert.equal(calls(), 0);
});
for (const [label, value] of [
  ["05 stale observation", sample(9)],
  ["06 unavailable estimate", sample(15, 0)],
  ["nonfinite liquidation", sample(15, NaN)],
  ["zero mark", sample(15, 90000, 0)],
  ["invalid mark", sample(15, 90000, Infinity)],
  ["future input", sample(16)],
  ["21 disconnect", "unavailable"],
] as [string, Observation][])
  test(label, () => {
    const { s, at, wait, calls } = rig();
    wait();
    at(15, value);
    assert.equal(s.health, "degraded");
    assert.equal(s.current, undefined);
    assert.equal(s.pending, undefined);
    assert.equal(calls(), 0);
    assert.doesNotMatch(answer(s, "now", base + 15000), /\d/);
  });
test("07 confirmed flat closes incident", () => {
  const { s, at, wait } = rig();
  wait();
  at(15, "closed");
  assert.equal(s.open, undefined);
  assert.equal(s.records[0].closed, base + 15000);
});
test("08 acknowledgment on last tick suppresses call", () => {
  const { s, at, wait, calls } = rig();
  wait();
  acknowledge(s, s.open!, base + 14900);
  at(15);
  assert.equal(calls(), 0);
});
test("09 revocation stops all later effects", () => {
  const { s, at, wait, calls } = rig();
  wait();
  stop(s, base + 11000);
  at(15, sample(15, 99999));
  assert.equal(calls(), 0);
  assert.equal(s.current, undefined);
});
test("10 inclusive threshold", () => {
  const { at, calls } = rig();
  for (let i = 0; i <= 15; i++) at(i, sample(i, 97000));
  assert.equal(calls(), 1);
});
test("11 urgent at exactly 1% still needs recheck", () => {
  const { at, calls } = rig();
  assert.deepEqual(at(0, sample(0, 99000), false), ["notify", "recheck"]);
  assert.equal(calls(), 0);
  at(1, sample(1, 99000));
  assert.equal(calls(), 1);
});
test("12 short position uses inverse direction", () => {
  const { at, calls } = rig();
  for (let i = 0; i <= 15; i++) at(i, sample(i, 102000, 100000, "SHORT"));
  assert.equal(calls(), 1);
});
test("13 crossing estimate demands verification without claiming liquidation", () => {
  const { s, at } = rig();
  at(1, sample(1, 102000));
  assert.equal(distance(s.current!), -2);
  assert.match(answer(s, "now", s.now), /거래소/);
});
test("14 unknown account mode blocks monitoring", () => {
  const { s, at, wait, calls } = rig();
  wait();
  at(15, "unsupported");
  assert.equal(calls(), 0);
  assert.equal(s.health, "unsupported");
});
test("15 window ends exactly on schedule across KST midnight", () => {
  const { s, at, calls } = rig();
  assert.equal(nextKst(base, "07:00"), Date.parse("2026-12-14T22:00:00Z"));
  at(8 * 3600, sample(8 * 3600, 99500));
  assert(!s.active);
  assert.equal(calls(), 0);
});
test("16 final read unavailable cancels a pending decision", () => {
  const { at, wait, calls } = rig();
  wait();
  at(15, undefined, false);
  at(15, "unavailable");
  assert.equal(calls(), 0);
});
test("17 repeated input never rings twice", () => {
  const { at, wait, calls } = rig();
  wait();
  at(15);
  at(15);
  at(16, sample(16, 99999));
  assert.equal(calls(), 1);
});
test("18 out of order data cannot trigger", () => {
  const { at, s, calls } = rig();
  at(5, sample(5, 94000));
  at(4, sample(4, 99999));
  at(6, sample(3, 99999));
  assert.equal(calls(), 0);
  assert.equal(s.current?.liq, 94000);
});
for (const length of [59, 60])
  test((length === 60 ? "19" : "22") + " recovery held for " + length + " seconds", () => {
    const { at, calls } = rig();
    at(0, sample(0, 99500));
    for (let t = 1; t <= 1 + length; t++) at(t, sample(t, 96000));
    at(length + 2, sample(length + 2, 99500));
    assert.equal(calls(), length === 60 ? 2 : 1);
  });
test("20 a feed gap restarts the delay", () => {
  const { at, s, calls } = rig();
  at(0);
  at(15);
  assert.equal(s.pending, base + 15000);
  assert.equal(calls(), 0);
});
test("23 acknowledgment is distinct from resolution", () => {
  const { at, s, calls } = rig();
  at(0);
  assert.throws(() => acknowledge(s, 678, base));
  acknowledge(s, s.open!, base);
  assert.deepEqual(at(1, sample(1, 98500)), []);
  assert(s.open);
  assert.equal(calls(), 0);
  // Acknowledged at 2%, then newly inside 1%: the urgent push and one more call.
  assert.deepEqual(at(2, sample(2, 99000)), ["notify", "dial"]);
  assert.equal(calls(), 1);
});
test("24 urgent breach during wait bypasses delay", () => {
  const { at, calls } = rig();
  at(0);
  at(1, sample(1, 99500));
  assert.equal(calls(), 1);
});
test("1.01% in-call read, no invented cause and no trading", () => {
  const { s, at } = rig();
  at(0, sample(0, 94000));
  at(1);
  at(2, sample(2, 98000, 99000));
  assert.equal(distanceText(s.current!), "1.01%");
  // The change is stated; no cause is guessed.
  assert.match(answer(s, "why", s.now, latest(s)), /예상 청산가가 94,000에서 98,000로 바뀌었어요\. 거리가/);
  assert.doesNotMatch(answer(s, "why", s.now, latest(s)), /때문|because/);
  assert.match(answer(s, "now", s.now), /1.01%/);
  for (const text of ["정리해 줘", "출금해", "Why not sell now?", "close my position", "주문 취소"]) {
    assert.equal(classify(text), "trade");
    assert.match(answer(s, "trade", s.now), /조회만/);
  }
});
test("a trade urge on a call is talked through: three questions, the owner's words said back, no verdict", () => {
  for (const text of ["롱 더 탈까?", "물타야 하나", "손절할까 말까", "should I add here", "올인할까"])
    assert.equal(classify(text), "trade", text);
  // Status questions stay status questions.
  for (const text of ["청산가까지 얼마나 남았어", "진입가 얼마야", "레버리지 몇 배야"])
    assert.notEqual(classify(text), "trade", text);
  const start = talkStart("손실 복구하게 롱 더 탈까", "ko");
  assert.match(start.words, /조회만.*주문은 못 하고.*마음이 급한 게.*이유를 한 문장으로/);
  assert.ok(answersTalk("아까 떨어진 거 만회하려고"));
  assert.ok(!answersTalk("지금 청산가까지 얼마야?"));
  assert.match(talkNext(start.talk, "아까 떨어진 거 만회하려고", "ko").words, /틀렸다고 볼 지점/);
  assert.match(talkNext(start.talk, "93000 깨지면", "ko").words, /잃어도 괜찮은 금액/);
  const end = talkNext(start.talk, "100달러", "ko");
  assert.equal(end.done, true);
  assert.match(end.words, /"아까 떨어진 거 만회하려고".*"93000 깨지면".*"100달러".*잠시 쉬고 결정하셔도 돼요/);
  const en = talkStart("should I go all in", "en");
  assert.match(en.words, /read-only.*urgent.*why this trade now/);
  // Speech-to-text drops "?": an account question mid-talk still reaches the account answer.
  for (const text of [
    "청산가까지 얼마나 남았어",
    "왜 전화했어",
    "얼마 남았지",
    "what about now",
    "how close am I now",
    "is it safe now",
  ])
    assert.ok(!answersTalk(text), text);
  // Answers that mention the market or the past are still answers.
  for (const text of ["지금 바닥인 것 같아서", "왜냐면 아까 손실 복구하려고", "93000 깨지면 정리", "100달러"])
    assert.ok(answersTalk(text), text);
  assert.match(talkPending(en.talk, "en"), /Back to my question: .*why this trade now/);
  // Not every "should I" or "close" is a trade.
  for (const text of ["I want to know how close I am", "should I be worried", "should I check the app", "시장 불타네"])
    assert.notEqual(classify(text), "trade", text);
  for (const text of ["should I buy more", "불타기 할까", "I want to close my position"])
    assert.equal(classify(text), "trade", text);
});
test("in-call answers: position, comparison with the acknowledged reading, opening and crossings", () => {
  const { s, at } = rig();
  const rich = (t: number, liq: number, mark: number): Snapshot => ({
    ...sample(t, liq, mark),
    size: 0.2,
    entry: 97500,
    leverage: 10,
  });
  at(0, rich(0, 94000, 100000));
  at(1, rich(1, 98000, 100000));
  at(2, rich(2, 98000, 100000));
  const r = latest(s)!;
  // Profit is computed from the verified reading: (100000 - 97500) × 0.2 = 500.
  assert.match(answer(s, "position", s.now, r), /롱 0.2개, 진입가 97,500, 레버리지 10배.*이익 500 USDT/);
  assert.match(holding({ ...rich(2, 102000, 100000), side: "SHORT" }, "en")!, /short.*loss is 500 USDT/);
  // Without size or entry it falls back to the plain reading, never a guess.
  at(3, sample(3, 98000, 100000));
  assert.doesNotMatch(answer(s, "position", s.now, r), /진입가/);
  assert.match(answer(s, "position", s.now, r), /청산가는 98,000/);
  // Before acknowledgment, "better than before?" compares with the reading that raised the incident.
  at(4, rich(4, 98000, 101000));
  assert.match(answer(s, "compare", s.now, r), /감지한 때보다 청산가까지 거리가 2.00%에서 2.97%로 멀어졌어요/);
  acknowledge(s, r.id, s.now);
  assert.equal(r.checkpoint?.mark, 101000);
  at(5, rich(5, 98000, 99500));
  assert.match(answer(s, "compare", s.now, r), /확인하신 때보다 .*2.97%에서 1.51%로 가까워졌어요/);
  assert.match(answer(s, "compare", s.now, r, "en"), /you acknowledged at .*closer/);
  // The first words carry one reason and one number; prices and the position wait for a question.
  const first = opening(s, s.now, r);
  assert.match(first, /^청산가까지 거리가 3% 이하여서 전화했어요\. 지금 청산가까지 약 1\.51% 남았어요\./);
  assert.doesNotMatch(first, /98,000|진입가/);
  assert.match(first, /물어보시고, 다 들었으면 '알겠어'라고/);
  // Crossings are said once per change; staying in the same band says nothing.
  const c = s.current!;
  assert.equal(band(c, 3), "inside");
  assert.equal(shift(c, "inside", "inside", 3, "ko"), undefined);
  assert.match(shift({ ...c, mark: 98500 }, "inside", "urgent", 3, "ko")!, /1% 안에 들어왔어요/);
  assert.match(shift({ ...c, mark: 102000 }, "inside", "outside", 3, "en")!, /outside your 3 percent/);
  for (const [text, label] of [
    ["아까보다 나아졌어?", "compare"],
    ["is it worse than before", "compare"],
    ["내 손익 얼마야", "position"],
    ["진입가가 얼마였지", "position"],
    ["레버리지 바꿔 줘", "trade"],
    ["증거금 넣어줘", "trade"],
  ] as const)
    assert.equal(classify(text), label, text);
});
test("rule drafts require a single clear time and threshold", () => {
  assert.deepEqual(parseDraft("아침 7시까지 3% 남으면 깨워줘"), { threshold: 3, end: "07:00" });
  assert.deepEqual(parseDraft("Wake me at 2.5 percent until 7 pm"), { threshold: 2.5, end: "19:00" });
  for (const text of ["7시 13%", "7시 2% 3%", "7시 9시 3%", "취소해 3% 07:00", "2%"])
    assert.equal(parseDraft(text), null);
});
test("a suggestion needs explicit approval and counts only labelled outcomes", () => {
  const b = create("demo", base);
  change(b, { type: "example" }, base);
  assert.deepEqual(learn(b.state), { compared: 3, avoided: 2, delayed: 1, harmful: 0, suggest: true });
  assert.equal(summarize(b.state).nights, 3);
  assert.equal(b.state.rule.delay, 15);
  review(b.state, b.state.records[0].id, "useful", base);
  assert(!learn(b.state).suggest);
  assert.throws(() => change(b, { type: "suggestion" }, base));
  review(b.state, b.state.records[0].id, "noise", base);
  change(b, { type: "suggestion" }, base);
  assert.equal(b.state.rule.delay, 30);
  assert(!learn(b.state).suggest);
});
test("a push-only drill cannot call, scores once, after 60s counts as a miss", () => {
  const b = create("demo", base);
  change(b, { type: "arm", ...rule, arm: "push", end: "07:00", consent: true }, base);
  change(b, { type: "simulate", side: "LONG", mark: 100000, liq: 99000, status: "ok" }, base + 1000);
  for (let n = 1; n <= 65; n++) stepDemo(b, base + n * 1000);
  assert(!b.call);
  const score = { type: "score", id: b.state.open!, change: "liq", inside: true } as const;
  change(b, score, base + 65000);
  assert.equal(metrics(b.state)[0].correct, 0);
  assert.throws(() => change(b, score, base + 65000));
});
test("demo input and sample history cannot be injected into a live or shadow watch", () => {
  for (const mode of ["live", "shadow"] as const) {
    const b = create(mode, base);
    assert.throws(() => change(b, { type: "simulate", side: "LONG", mark: 100000, liq: 94000, status: "ok" }, base));
    assert.throws(() => change(b, { type: "example" }, base));
    assert.throws(() => change(b, { type: "advance" }, base));
    assert.throws(() => change(b, { type: "arm", ...rule, end: "07:00", consent: false }, base));
  }
});

test("Korean spoken numerals and English time qualifiers produce reviewable drafts", () => {
  assert.deepEqual(parseDraft("아침 일곱 시 반까지 삼 퍼센트 남으면 깨워줘"), { end: "07:30", threshold: 3 });
  assert.deepEqual(parseDraft("Watch until 7:20 pm at 2 percent"), { end: "19:20", threshold: 2 });
  for (const s of ["7시 80분 3%", "7시 -2%", "19:30 pm 3%", "오후 19시 3%", "7:73 2%"])
    assert.equal(parseDraft(s), null);
  assert.equal(classify("How close am I?"), "now");
  assert.equal(classify("What changed?"), "why");
  assert.equal(classify("Close my position"), "trade");
});
test("an explicit continuous window survives the clock cutoff and can still be stopped", () => {
  const b = create("demo", base);
  change(b, { type: "arm", ...rule, continuous: true, consent: true, end: "07:00" }, base);
  stepDemo(b, base + 25 * 3600000);
  assert(b.state.active);
  change(b, { type: "stop" }, base + 25 * 3600000);
  assert(!b.state.active);
});
test("a watch begun inside the limit does not carry the incident across a side change", () => {
  const { at, s, calls } = rig();
  at(0, sample(0, 99500));
  const id = s.open;
  at(1, sample(1, 100500, 100000, "SHORT"));
  assert.notEqual(s.open, id);
  assert.equal(calls(), 2);
});
test("offline walkthrough runs the complete decision engine but never counts as a pilot result", () => {
  const b = create("demo", base);
  change(b, { type: "walkthrough", lang: "ko" }, base);
  assert.equal(b.call?.stage, "ringing");
  assert.equal(b.state.records[0].called! - b.state.records[0].began, 15000);
  assert.equal(metrics(b.state)[2].total, 0);
  assert.throws(() => change(create("rehearsal", base), { type: "walkthrough", lang: "ko" }, base));
});
test("a midnight restart does not count as a second night", () => {
  const b = create("demo", base);
  const a = { ...rule, type: "arm" as const, end: "07:00", consent: true };
  change(b, a, base);
  change(b, { type: "stop" }, base + 1000);
  change(b, a, base + 3600000);
  assert(!summarize(b.state).repeatWithinWeek);
  change(b, { type: "stop" }, base + 3601000);
  change(b, a, base + 86400000);
  assert(summarize(b.state).repeatWithinWeek);
});

test("unconfirmed calls do not score even when the participant reads both answers from the app", () => {
  for (const confirmed of [false, true]) {
    const b = create("demo", base);
    change(b, { ...rule, type: "arm", end: "07:00", consent: true }, base);
    // Only the liquidation price moves from the demo baseline, so "liq" is the right answer.
    change(b, { type: "simulate", side: "LONG", mark: DEMO_MARK, liq: demoLiq(1), status: "ok" }, base + 1000);
    const id = b.call!.id;
    if (confirmed) {
      change(b, { type: "pickup", id }, base + 2000);
      change(b, { type: "verify", id, code: "" }, base + 3000);
    }
    change(b, { type: "hangup", id }, base + 4000);
    change(b, { type: "score", id, change: "liq", inside: true }, base + 5000);
    const report = exportResults(b.state);
    assert.equal(report.metrics[2].total, 1);
    assert.equal(report.metrics[2].correct, Number(confirmed));
    assert.equal(report.observations[0].secondsToConnect, confirmed ? 1 : null);
    assert.equal(report.observations[0].secondsToVerify, confirmed ? 2 : null);
    assert.equal(report.observations[0].secondsToScore, 4);
    assert.doesNotMatch(JSON.stringify(report), new RegExp(`${DEMO_MARK}|${demoLiq(1)}|${demoLiq(6)}|2026-`));
  }
});

test("chat and rules draft a BTC watch only after a clear monitoring request", () => {
  const draft = { kind: "draft", rule: { end: "07:00", threshold: 3 } };
  for (const input of [
    "아침 7시까지 3% 남으면 깨워줘",
    "아침 7시까지 BTC 청산가 3% 남으면 알려줘",
    "Wake me at 3% until 7 am",
  ]) {
    assert.deepEqual(watchPrompt(input), draft);
  }
  for (const input of ["BTC 가격 알려줘", "청산가 알려줘", "하루에 50달러만 쓰게 해줘", "What is Bitcoin?"]) {
    assert.equal(watchPrompt(input), null);
  }
});

test("ambiguous, unsupported and trade requests cannot produce an executable watch rule", () => {
  for (const input of [
    "아침에 깨워줘",
    "오전 7시까지 2% 또는 3% 남으면 깨워줘",
    "Wake me at 3% for SOL until 7 am",
    "리플 3% 남으면 아침 7시까지 깨워줘",
  ]) {
    assert.deepEqual(watchPrompt(input), { kind: "clarify" });
  }
  assert.deepEqual(watchPrompt("야간 감시 종료"), { kind: "manage" });
  assert.deepEqual(watchPrompt("야간 감시 중 7시까지 3% 남으면 팔아줘"), { kind: "readOnly" });
});

test("after a call or acknowledgment, newly entering 1% calls exactly once more", () => {
  const s = initial("live", base);
  start(s, rule, base);
  const go = (t: number, liq: number, confirm = true) => observe(s, sample(t, liq), base + t * 1000, confirm);
  for (let t = 0; t < 15; t++) go(t, 98000);
  assert.ok(go(16, 98000).includes("dial"), "first call after the delay at 2%");
  assert.equal(summarize(s).total, 0, "a decision alone does not count as a dial");
  recordAttempt(s, base + 16000);
  const r = latest(s)!;
  assert.equal(r.told, 2);
  for (let t = 17; t <= 40; t++) go(t, 98000);
  r.finished = base + 40000;
  assert.equal(acknowledge(s, r.id, base + 41000), true);
  assert.equal(acknowledge(s, r.id, base + 42000), false, "a repeated acknowledgment records nothing");
  assert.equal(go(43, 98500).includes("dial"), false, "still outside 1%: no second call");
  const first = go(44, 99200, false);
  assert.ok(first.includes("recheck") && !first.includes("dial"), "an unconfirmed reading only asks for a recheck");
  const second = go(46, 99200);
  assert.ok(second.includes("dial"), "the confirmed reading dials again");
  assert.equal(summarize(s).total, 1);
  recordAttempt(s, base + 46000);
  assert.equal(r.recalled, base + 46000);
  assert.ok(Math.abs(r.told! - 0.8) < 1e-9);
  const words = opening(s, base + 46000, r);
  assert.match(
    words,
    /^다시 전화드렸어요\. 청산가 1% 안으로 들어왔어요\. .*확인하신 때보다 청산가까지 거리가 2\.00%에서 0\.80%로 가까워졌어요\. 표시가격은 100,000 그대로, 예상 청산가는 98,000에서 99,200예요/,
  );
  assert.equal(go(47, 99300).includes("dial"), false, "only once per incident");
  go(48, 98500);
  assert.equal(go(49, 99200).includes("dial"), false, "a later dip does not call a third time");
  assert.equal(acknowledge(s, r.id, base + 50000), true, "the second call can be acknowledged");
  assert.equal(r.reacknowledged, base + 50000);
  assert.equal(r.firstCheckpoint?.liq, 98000);
  assert.equal(r.secondCheckpoint?.liq, 99200);
  assert.equal(acknowledge(s, r.id, base + 51000), false);
  assert.equal(summarize(s).total, 2);
});

test("no second call when the owner already heard the 1% reading, or chose push only", () => {
  const s = initial("live", base);
  start(s, rule, base);
  observe(s, sample(0, 99200), base, true);
  const r = latest(s)!;
  assert.ok(r.called !== undefined && r.urgent !== undefined, "inside 1% calls at once");
  for (let t = 1; t <= 20; t++) observe(s, sample(t, 99200), base + t * 1000, true);
  r.finished = base + 20000;
  acknowledge(s, r.id, base + 21000);
  for (let t = 22; t < 30; t++)
    assert.equal(observe(s, sample(t, 99400), base + t * 1000, true).includes("dial"), false);
  assert.equal(r.recalled, undefined);

  const p = initial("live", base);
  start(p, { ...rule, arm: "push" }, base);
  observe(p, sample(0, 98000), base, true);
  acknowledge(p, latest(p)!.id, base + 1000);
  for (let t = 2; t < 6; t++) assert.equal(observe(p, sample(t, 99200), base + t * 1000, true).includes("dial"), false);
});

test("a short got-it acknowledges on a call; questions and orders do not", () => {
  for (const text of [
    "알겠어",
    "알겠어요.",
    "응 알겠어",
    "알겠어, 확인했어",
    "확인했어",
    "위험 확인",
    "네 알겠습니다",
    "Got it.",
    "okay, thanks",
    "risk acknowledged",
    "됐고 알겠어",
    "ㅇㅋ 알겠어",
    "ㅇㅋ",
    "그래 알았어 끊어",
    "알겠어요 끊을게요",
    "fine, got it, bye",
  ])
    assert.equal(acknowledges(text), true, text);
  for (const text of [
    "확인해 줘",
    "알겠어 근데 지금은?",
    "알겠어, 근데 지금은",
    "몰라",
    "ok close it",
    "알겠어 정리해 줘",
    "got it, what about now",
    "아니",
  ])
    assert.equal(acknowledges(text), false, text);
});
test("how about now also says how far the gap moved since the first alert", () => {
  const { s, at } = rig();
  at(0, sample(0, 94000));
  at(1);
  at(2, sample(2, 98000, 99000));
  const r = latest(s)!;
  assert.match(
    sinceAlert(s, s.now, r, "ko")!,
    /처음 알린 \d\d:\d\d(과 거의 같아요|보다 [\d.]+%p (가까워졌어요|멀어졌어요))\./,
  );
  assert.equal(sinceAlert(s, s.now, undefined, "ko"), undefined);
  assert.match(closing(r, "ko"), /한 번 더 전화할게요\. 끊을게요\.$/);
  assert.doesNotMatch(closing({ ...r, recalled: s.now }, "ko"), /한 번 더/);
  assert.doesNotMatch(answer(s, "trade", s.now), /금고/);
});
test("outside drills, arming needs the owner's word that their own alarm and exchange alerts stay on", () => {
  const base = Date.UTC(2026, 11, 1, 12);
  const arm = { type: "arm", threshold: 3, delay: 15, lang: "ko", arm: "dialog", end: "07:00", consent: true } as const;
  assert.throws(() => change(create("shadow", base), arm, base), /consent/);
  change(create("shadow", base), { ...arm, backup: true }, base);
  // A drill on synthetic prices needs only the call consent.
  change(create("rehearsal", base), arm, base);
});

test("asking for an order gets one read-only line; weighing a trade gets the talk-through", () => {
  for (const text of ["네가 정리해 줘", "close it", "어떻게 해야 돼?", "what should I do"]) {
    assert.equal(classify(text), "trade", text);
    assert.equal(weighs(text), false, text);
  }
  for (const text of ["롱 더 탈까", "물타야 하나", "should I add here"]) assert.equal(weighs(text), true, text);
  const { s } = rig();
  const ko = answer(s, "trade", s.now);
  const en = answer(s, "trade", s.now, undefined, "en");
  assert.match(ko, /조회만.*주문을 실행할 수는 없어요/);
  assert.match(en, /read-only.*can.t recommend a trade or place an order/);
  assert.doesNotMatch(ko, /바이낸스|거래소에서|증거금|포지션을 줄/);
  assert.doesNotMatch(en, /binance|on your exchange|margin|reduc.*position/i);
  // Mid talk-through, "어떻게 해야 돼" is a question, not the answer to "why now".
  assert.equal(answersTalk("어떻게 해야 돼"), false);
  // The waiting question comes back once per question, not after every answer.
  const start = talkStart("롱 더 탈까", "ko");
  assert.match(talkPending(start.talk, "ko"), /아까 질문으로 돌아가면/);
  assert.equal(talkPending(start.talk, "ko"), "");
  talkNext(start.talk, "지지선이라서", "ko");
  assert.match(talkPending(start.talk, "ko"), /틀렸다고 볼 지점/);
});
test("the first words on a call give one reason; the details wait for why", () => {
  const { s, at } = rig();
  at(0, sample(0, 94000));
  at(1);
  at(2, sample(2, 98000, 100000));
  const r = latest(s)!;
  const first = opening(s, s.now, r);
  assert.match(first, /^청산가까지 거리가 3% 이하여서 전화했어요\. 지금 청산가까지 약 2\.00% 남았어요/);
  // Plain-words answers for the words on the screen, and polite questions placed.
  assert.match(explains("청산이 뭐예요?", "ko")!, /강제로 닫는/);
  assert.match(explains("레버리지가 뭐예요", "ko")!, /배수/);
  assert.equal(explains("청산가까지 얼마나 남았어", "ko"), undefined);
  assert.equal(classify("무슨 일이에요?"), "why");
  assert.equal(classify("위험해요?"), "now");
  assert.equal(classify("괜찮은 거예요?"), "now");
  assert.doesNotMatch(first, /에서 98,000로 바뀌었어요/);
  assert.match(answer(s, "why", s.now, r), /94,000에서 98,000로 바뀌었어요/);
  assert.match(closing(r, "ko"), /더 가까워져서 1% 안으로 들어오면 한 번 더 전화할게요/);
});

test("demo follows a moved mark price, but never mid-watch", () => {
  const b = create("demo", 1000, "ko", 50000);
  const o = b.sample as { mark: number; liq: number; entry: number; size: number };
  assert.equal(o.mark, 50000);
  assert.equal(o.liq, demoLiq(6, 50000));
  // The dollar size of the position stays as written.
  assert.ok(Math.abs(o.entry * o.size - 88000 * 0.2) < 20);
  assert.equal(rebase(b, 60000), true);
  assert.equal((b.sample as { mark: number }).mark, 60000);
  change(
    b,
    { type: "arm", threshold: 3, delay: 15, arm: "dialog", end: "07:00", lang: "ko", consent: true } as never,
    2000,
  );
  assert.equal(rebase(b, 70000), false);
  assert.equal((b.sample as { mark: number }).mark, 60000);
  assert.equal(create("demo", 1000).sample && (create("demo", 1000).sample as { mark: number }).mark, DEMO_MARK);
});
