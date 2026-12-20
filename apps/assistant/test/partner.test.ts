import { expect, it } from "vitest";
import { reflection } from "../src/reflection";
import type { Msg } from "../src/model";

const user = (text: string): Msg => ({ role: "user", id: "u", text });
it("uses only the active conversation's evidence, never another conversation or the assistant's claim", () => {
  const a = [user("ETH broke resistance")];
  const b = [user("BNB made a new low")];
  expect(reflection("Challenge me", a)).toContain("ETH");
  expect(reflection("Challenge me", b)).toContain("BNB");
  expect(reflection("Challenge me", b)).not.toContain("ETH");
  expect(reflection("Challenge me", [{ ...a[0], role: "assistant" }])).not.toContain("ETH");
  expect(reflection("Challenge me")).not.toContain("BNB");
});
it("lets the user stop, return and reuse only the principles they saved", () => {
  const rule = "Wait for a close";
  expect(reflection("I might miss out", [], [rule])).toContain(rule);
  expect(reflection("I might miss out")).not.toContain(rule);
  expect(reflection("I'll wait", [user("I might miss out")])).toMatch(/pause|멈춰/);
});
