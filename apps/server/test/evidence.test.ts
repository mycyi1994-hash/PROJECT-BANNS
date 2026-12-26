import { test } from "node:test";
import assert from "node:assert/strict";
import type { Incident, State } from "@banns/watch/engine";
import { report, QUESTIONS } from "../src/evidence";

const t0 = Date.parse("2026-12-19T15:00:00Z");
const rule = { threshold: 2, delay: 15 as const, until: t0 + 3600000, lang: "ko" as const, arm: "dialog" as const };
const trigger = { side: "LONG" as const, mark: 87400, liq: 85652, at: t0, size: 0.2, entry: 88000, leverage: 15 };
const incident: Incident = {
  id: 7,
  rule,
  revision: 1,
  trigger,
  began: t0,
  called: t0 + 15200,
  connected: t0 + 21000,
  verified: t0 + 24500,
  acknowledged: t0 + 61000,
  delivery: "ended",
  closed: t0 + 300000,
  recovered: t0 + 300000,
};
const state = (records: Incident[]) =>
  ({
    mode: "live",
    rule,
    active: true,
    revision: 1,
    seq: 1,
    health: "ok",
    now: t0,
    records,
    logs: [],
    nights: [],
  }) as State;

test("the evidence draft has the call timings and nothing private", () => {
  const md = report(
    [
      {
        label: "참가자 3",
        state: state([incident]),
        calls: [{ incident: 7, dialed: t0 + 15400, connected: t0 + 21000, ended: t0 + 61500, result: "acknowledged" }],
      },
    ],
    { since: t0 - 3600000, now: t0 + 3600000, commit: "abc1234" },
  );
  assert.match(md, /서버 커밋: abc1234/);
  assert.match(md, /## 참가자 3 \(live\)/);
  assert.match(md, /청산가까지 2\.00%/);
  assert.match(md, /조건 충족 → 전화 결정 \| 15\.2초/);
  assert.match(md, /발신 → 받음 \| 5\.6초/);
  assert.match(md, /조건 충족 → 확인 \| 61\.0초/);
  assert.match(md, /기준 밖으로 회복/);
  for (const [q] of QUESTIONS) assert.ok(md.includes(q));
  // Times and distances only: no mark, liquidation price, size or entry.
  for (const secret of ["87400", "87,400", "85652", "85,652", "88000", "0.2 "]) assert.ok(!md.includes(secret), secret);
});

test("incidents outside the window and empty watches are left out", () => {
  const md = report([{ label: "참가자 1", state: state([{ ...incident, began: t0 - 86400000 * 2 }]), calls: [] }], {
    since: t0 - 3600000,
    now: t0 + 3600000,
    commit: "x",
  });
  assert.ok(!md.includes("참가자 1"));
  assert.match(md, /이 범위에 사건이 없다/);
});

test("a practice call is marked so it is not counted", () => {
  const md = report([{ label: "참가자 2", state: state([{ ...incident, example: true }]), calls: [] }], {
    since: t0 - 3600000,
    now: t0 + 3600000,
    commit: "x",
  });
  assert.match(md, /연습 통화/);
  assert.match(md, /발신 기록 \| 없음/);
});

test("field aggregates separate shadow and live exposure, keep zero-event watches and omit identifiers", async () => {
  const { aggregate } = await import("../src/evidence");
  const live = state([{ ...incident, before: { ...trigger, liq: 82156, at: t0 - 1000 } }, { ...incident, example: true }]);
  live.logs = [{ kind: "armed", at: t0, seq: 1 }];
  const shadow: State = { ...live, mode: "shadow", records: [] };
  const result = aggregate([live, shadow, { ...live, mode: "rehearsal" as const }].map(s => ({
    label: "private name", state: s, calls: [],
  })), t0, t0 + 3600000);
  assert.equal(result[0].watchedMinutes, 60);
  assert.equal(result[0].crossings, 0);
  assert.equal(result[1].changes.liq, 1);
  assert.equal(result[1].estimateOnlyPer100WatchHours, 100);
  assert.doesNotMatch(JSON.stringify(result), /private name|87400|82156|85652|rehearsal/);
});
