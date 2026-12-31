import { test } from "node:test";
import assert from "node:assert/strict";
import { fieldReport } from "../src/cohort";

const sample = {
  channel: "C01", priceCents: 1000, invited: 18, declined: 4, started: 12, dueDay7: 10,
  missingDay7: 2, voluntarySecondNight: 5, offered: 10, paidContinuations: 2, paidAfterReuse: 1,
  receivedCents: 2000, completedCalls: 20, failedCalls: 3,
  carrierCents: 600, speechCents: 200, modelCents: 100, failureCents: 100,
};
test("field report retains lost follow-ups, separates receipts from prices and counts failed attempts", () => {
  const [r] = fieldReport([sample]);
  assert.equal(r.confirmedReuseRate, 0.5);
  assert.equal(r.pendingDay7, 2);
  assert.equal(r.paidRate, 0.2);
  assert.equal(r.costPerCompletedCallCents, 50);
  assert.equal(r.contributionPerPayerCents, 500);
  assert.equal(fieldReport([{ ...sample, failureCents: null }])[0].contributionCents, null);
  assert.equal(fieldReport([{ ...sample, receivedCents: null }])[0].contributionCents, null);
  assert.equal(fieldReport([{ ...sample, completedCalls: 0 }])[0].costPerCompletedCallCents, null);
});
test("reject impossible counts, identifiers, duplicate cohorts and negative expenses", () => {
  for (const invalid of [{ declined: 9 }, { missingDay7: 8 }, { paidAfterReuse: 4 }, { channel: "name" },
    { failureCents: -1 }, { modelCents: 1.1 }, { phone: "sensitive" }])
    assert.throws(() => fieldReport([{ ...sample, ...invalid }]));
  assert.throws(() => fieldReport([sample, sample]));
});
