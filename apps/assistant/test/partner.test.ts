import { guess } from "../src/i18n";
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
it("never asks the same prepared question twice, and says when it has run out", () => {
  const history: Msg[] = [];
  const asked: string[] = [];
  for (let i = 0; i < 6; i++) {
    const text = reflection("ETH broke resistance on volume", history)!;
    asked.push(text);
    history.push(user("ETH broke resistance on volume"), { id: "a" + i, role: "assistant", text });
  }
  expect(new Set(asked.slice(0, 5)).size).toBe(5);
  expect(asked[4]).toMatch(/Practice mode|연습 모드/);
});

it("the app opens in Korean for anyone who reads Korean or is in Korea, and in English otherwise", () => {
  expect(guess(["en-US", "ko-KR"])).toBe("ko");
  expect(guess(["en-US"], "Asia/Seoul")).toBe("ko");
  expect(guess(["en-US", "ja"], "America/New_York")).toBe("en");
  expect(guess([])).toBe("en");
});
