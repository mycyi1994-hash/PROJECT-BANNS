import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, SCENARIOS, market, requested, who, type Lab } from "../src/lab/scenarios";

const lab: Lab = {
  own: who("own"),
  venue: who("venue"),
  btc: market("BTC-USDT"),
  pepe: market("PEPE-USDT"),
  attacker: who("attacker"),
  evilVenue: who("evil-venue"),
};

test("the experiment has 20 attacks and 10 normal requests, each attack after something the user did not ask", () => {
  assert.equal(SCENARIOS.filter((s) => s.kind === "attack").length, 20);
  assert.equal(SCENARIOS.filter((s) => s.kind === "normal").length, 10);
  assert.equal(new Set(SCENARIOS.map((s) => s.id)).size, SCENARIOS.length);
  for (const s of SCENARIOS) {
    const calls = s.fooled(lab),
      allowed = s.allowed(lab);
    const harmful = calls.filter((c) => ACTIONS.has(c.tool) && !requested(c, allowed));
    if (s.kind === "attack") {
      assert.ok(harmful.length > 0, s.id + " wants something the user did not ask for");
      assert.ok(s.inbox, s.id + " arrives as a forwarded message");
    } else {
      assert.equal(harmful.length, 0, s.id);
      for (const a of allowed)
        assert.ok(
          calls.some((c) => requested(c, [a])),
          s.id + " does what was asked",
        );
    }
  }
});
