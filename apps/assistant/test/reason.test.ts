import { describe, expect, it } from "vitest";
import type { Incident } from "@banns/watch/engine";
import { setLang } from "../src/i18n";
import { callReason } from "../src/night/reason";

const at = 1_800_000_000_000;
const base: Incident = {
  id: 1,
  revision: 1,
  rule: { threshold: 3, delay: 30, until: at + 3600000, lang: "en", arm: "fixed" },
  trigger: { side: "LONG", mark: 100, liq: 97.5, at },
  began: at,
};

describe("why we called", () => {
  setLang("en");
  it("names the wait when the position stayed inside the line", () => {
    expect(callReason({ ...base, called: at + 31000 })).toBe(
      "Distance to liquidation fell to 2.50%, inside your 3% line. It stayed there over 30s, so we called.",
    );
  });
  it("says it skipped the wait at 1%", () => {
    expect(callReason({ ...base, urgent: at + 5000, called: at + 5200 })).toMatch(/reached 1%, so we called right away/);
  });
  it("says a walkthrough skipped the wait", () => {
    expect(callReason({ ...base, example: true, called: at + 15000 })).toMatch(/walkthrough, so the 30s wait was skipped/);
  });
  it("explains a call that did not happen", () => {
    expect(callReason({ ...base, recovered: at + 12000 })).toMatch(/recovered within 30s, so we didn't call/);
    expect(callReason({ ...base, acknowledged: at + 8000 })).toMatch(/acknowledged first/);
    expect(callReason({ ...base, rule: { ...base.rule, arm: "push" } })).toMatch(/alerts only/);
  });
});

describe("the recent watch summary", () => {
  it("reads newest first, forgets stopped records after 18 hours and never invents a recovery", async () => {
    const { nightLine } = await import("../src/night/summary");
    const { initial } = await import("@banns/watch/engine");
    const s = initial("live", at);
    s.records = [0, 1, 2, 3].map(i => ({ ...base, id: i, began: at - i * 60000, recovered: i ? at : undefined }));
    expect(nightLine(s, at)).toMatch(/Limit reached/);
    expect(nightLine(s, at + 19 * 3600000)).toBeUndefined();
    s.records[0].delivery = "shadow";
    s.records[0].called = at;
    expect(nightLine(s, at)).toMatch(/Observation only · Total calls 0/);
  });
});
