import { test } from "node:test";
import assert from "node:assert/strict";
import { compare, evaluate, plan } from "../src/pilot";
import { create, exportResults } from "@banns/watch/session";

function rehearsal() {
  const b = create("rehearsal", Date.now());
  const r = exportResults(b.state);
  r.observations = (["push", "fixed", "dialog"] as const).map((arm, i) => ({
    incident: i + 1,
    ruleVersion: i + 1,
    pushConfigured: true,
    limit: 3,
    delay: 15,
    origin: "direct",
    arm,
    change: "liq",
    screenOnly: false,
    wrongCodes: 0,
    questions: 0,
    ambiguous: 0,
    resolved: 0,
    verified: i === 2,
    delivery: i === 0 ? undefined : i === 1 ? "missed" : "ended",
    interrupted: false,
    secondsToDecision: i ? 15 : null,
    secondsToConnect: i === 2 ? 22 : null,
    secondsToVerify: i === 2 ? 26 : null,
    secondsToEnd: i ? 45 : null,
    secondsToAck: null,
    score: i === 0 ? null : true,
    secondsToScore: i ? 48 : null,
    feedback: undefined,
  }));
  return r;
}
test("each order is assigned twice, misses and missing answers stay in the denominator", () => {
  assert.equal(plan.length, 12);
  assert.equal(new Set(plan.map((p) => p.order)).size, 6);
  for (const p of plan) assert.equal(plan.filter((x) => x.order === p.order).length, 2);
  const a = compare([rehearsal()]);
  assert.equal(a.trials, 3);
  assert.deepEqual(a.correct, { push: 0, fixed: 0, dialog: 1 });
  assert.equal(a.pairs.dialogOnly, 1);
  assert.equal(a.missingAnswers, 1);
  assert.equal(a.delivery.missed, 1);
  assert.equal(evaluate(a).decision, "awaiting audit");
  const audit = { reviewedCalls: 24, wrongNumbers: 0, disclosedBeforeVerification: 0 };
  const full = { ...a, participants: 12, dialogMinusFixed: 3 };
  assert.equal(evaluate(full, audit).decision, "consider follow-up study");
  assert.equal(evaluate(full, { ...audit, wrongNumbers: 1 }).decision, "hold");
  assert.equal(evaluate(full, { ...audit, reviewedCalls: 23 }).decision, "hold");
  assert.deepEqual(a.orderDeviations, []);
});
test("paired report refuses repeated, incomplete and demo records and flags unconfigured push", () => {
  const r = rehearsal();
  assert.throws(() => compare([r, r]));
  assert.throws(() => compare([{ ...r, mode: "demo" }]));
  assert.throws(() => compare([{ ...r, observations: r.observations.slice(1) }]));
  r.observations[0].pushConfigured = false;
  r.observations[2].secondsToScore = 61;
  assert.deepEqual(compare([r]).setupDeviations, ["P01"]);
  assert.equal(compare([r]).pairs.neither, 1);
});

test("screen switches, failed verification, question use and independently scored labels stay distinct", () => {
  const r = rehearsal();
  Object.assign(r.observations[1], { delivery: "screen", screenOnly: true, secondsToConnect: 19, wrongCodes: 1 });
  Object.assign(r.observations[2], { questions: 4, ambiguous: 3, resolved: 2 });
  const stats = compare([r]);
  assert.equal(stats.phones.fixed.switched, 1);
  assert.equal(stats.phones.fixed.unverifiedAfterPickup, 1);
  assert.equal(stats.phones.fixed.wrongCodes, 1);
  assert.equal(stats.phones.fixed.meanVerifySeconds, null);
  assert.equal(stats.phones.dialog.meanVerifySeconds, 4);
  assert.equal(stats.phones.dialog.withQuestions, 1);
  const audit = { reviewedCalls: 2, wrongNumbers: 0, disclosedBeforeVerification: 0 };
  assert.equal(evaluate(stats, audit).classification, undefined);
  const intent = { bothCorrect: 1, assistedOnly: 1, localOnly: 1, bothWrong: 0 };
  assert.deepEqual(evaluate(stats, { ...audit, intent }).classification,
    { reviewed: 3, unreviewed: 1, localCorrect: 2, assistedCorrect: 2, corrections: 1, regressions: 1 });
  assert.throws(() => evaluate(stats, { ...audit, intent: { ...intent, assistedOnly: 2 } }));
  r.observations[2].change = "unknown";
  assert.equal(compare([r]).correct.dialog, 0);
  assert.deepEqual(compare([r]).setupDeviations, ["P01"]);
  r.observations[2].change = "liq";
  r.observations[2].secondsToVerify = 5;
  assert.equal(compare([r]).correct.dialog, 0);
});
