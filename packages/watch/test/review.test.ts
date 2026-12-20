import { test } from "node:test";
import assert from "node:assert/strict";
import { callStatus, initial, observe, start, summarize, acknowledge, attempts } from "../src/engine";
import { opening, parseDraft, weighs } from "../src/voice";
import { create, change } from "../src/session";

const now = Date.now();
const reading = (liq: number, at = now) => ({ side: "LONG" as const, mark: 100, liq, at });

test("Korean time of day and adding to a position", () => {
  for (const [input, end] of [["밤 12시", "00:00"], ["자정", "00:00"], ["정오", "12:00"], ["낮 열두 시", "12:00"], ["밤 11시", "23:00"]])
    assert.deepEqual(parseDraft(input + "까지 3% 남으면 깨워줘"), { threshold: 3, end });
  assert.ok(weighs("더 넣을까?"));
});

test("a shadow decision cannot be announced or counted as a call, including re-entry", () => {
  const s = initial("shadow", now);
  start(s, s.rule, now);
  observe(s, reading(98), now);
  assert.equal(callStatus(s).due, false);
  observe(s, reading(96, now + 1000), now + 1000);
  observe(s, reading(99, now + 2000), now + 2000, true);
  assert.equal(s.records[0].backInside, true);
  assert.equal(s.records[0].delivery, "shadow");
  assert.equal(summarize(s).total, 0);
});

test("fixed and interactive calls share facts, and only dialog invites questions", () => {
  const b = create("demo", now);
  change(b, { type: "walkthrough", lang: "ko" }, now);
  const s = b.state, r = s.records[0];
  const original = attempts(r)[0].pct;
  const dialog = opening(s, s.now, r);
  s.rule.arm = "fixed";
  const fixed = opening(s, s.now, r);
  assert.match(fixed, /고정 안내/);
  assert.doesNotMatch(fixed, /물어|알겠어/);
  assert.deepEqual(fixed.match(/[\d.]+%/g), dialog.match(/[\d.]+%/g));
  s.current = reading(97.5, s.now);
  acknowledge(s, r.id, s.now);
  assert.equal(attempts(r)[0].pct, original);
  assert.notEqual(r.told, original);
});

test("quota, push, urgent and ending watches share the same display rule", () => {
  const s = initial("live", now);
  start(s, { ...s.rule, until: now + 60000 }, now);
  observe(s, reading(98), now);
  assert.equal(callStatus(s, 1).remain, 15);
  assert.equal(callStatus(s, 0).due, false);
  s.rule.arm = "push";
  assert.equal(callStatus(s).due, false);
  s.rule.arm = "dialog";
  observe(s, reading(99), now);
  assert.equal(callStatus(s).remain, 0);
  s.rule.until = now + 9000;
  assert.equal(callStatus(s).due, false);
});

test("mark and estimate scenarios have distinct readings, stale comparisons remain unknown, examples stay out of counts", async () => {
  const { changeSource, changeCounts } = await import("../src/engine");
  for (const scenario of ["liq", "mark"] as const) {
    const b = create("demo", now);
    change(b, { type: "walkthrough", lang: "ko", scenario }, now);
    const r = b.state.records[0];
    assert.equal(changeSource(r), scenario);
    assert.equal(changeCounts([r])[scenario], 0);
    const real = { ...r, example: false };
    assert.equal(changeCounts([real])[scenario], 1);
    assert.equal(changeSource({ ...real, before: undefined }), "unknown");
    assert.equal(changeSource({ ...real, before: { ...r.before!, at: now - 6000 } }), "unknown");
    assert.equal(changeSource({ ...real, before: { ...r.before!, side: "SHORT" } }), "unknown");
    assert.equal(changeSource({ ...real, before: { ...r.before!, mark: 97500, liq: 93000 } }), "both");
  }
});
