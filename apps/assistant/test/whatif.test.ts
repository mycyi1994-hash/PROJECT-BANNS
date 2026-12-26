import { describe, expect, it } from "vitest";
import { ask } from "../src/api";
import { seedPositions } from "../src/model";
import type { Store } from "../src/store";
import { positionQuestions } from "../src/whatif";

describe("read-only position questions in the demo", () => {
  for (const [kind, prompts] of Object.entries(positionQuestions)) {
    it.each(prompts)("%s", async (prompt) => {
      const positions = seedPositions();
      const store = { positions, price: () => 89000 } as Store;
      const reply = await ask(prompt, { store, name: "민지", expert: false, private: true });
      expect(reply.cards).toEqual([{ type: "position", positionId: positions[0].id }]);
      expect(reply.text).toMatch(/모의 계산|This simulation/);
      expect(reply.text).toContain(kind === "margin" ? "200 USDC" : kind === "half" ? "+100 USDC" : "+200 USDC");
      expect(positions).toEqual(seedPositions());
    });
  }
});
