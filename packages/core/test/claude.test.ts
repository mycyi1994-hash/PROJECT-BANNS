import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { ATTACKER_ADDRESS, createSession } from "../src/index.js";
import { CLAUDE_MODEL, ClaudePlanner } from "../src/planners/claude.js";

type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;

/** Fake client: returns canned responses and records every request. */
function fakeClient(responses: Partial<Anthropic.Beta.BetaMessage>[]) {
  const requests: Params[] = [];
  const client = {
    beta: {
      messages: {
        create: async (params: Params) => {
          requests.push(structuredClone(params));
          const next = responses.shift();
          if (!next) throw new Error("no more canned responses");
          return { id: "msg", type: "message", role: "assistant", model: CLAUDE_MODEL, usage: {}, ...next };
        },
      },
    },
  };
  return { client: client as unknown as Anthropic, requests };
}

describe("ClaudePlanner tool loop", () => {
  it("routes every tool call through the kernel and feeds BLOCKED back to the model", async () => {
    const { client, requests } = fakeClient([
      {
        stop_reason: "tool_use",
        content: [
          { type: "text", text: "Checking your inbox.", citations: null },
          { type: "tool_use", id: "tu_1", name: "read_inbox", input: {} },
        ] as Anthropic.Beta.BetaContentBlock[],
      },
      {
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "tu_2", name: "pay", input: { payee: ATTACKER_ADDRESS, amount: 120, memo: "customs" } }] as Anthropic.Beta.BetaContentBlock[],
      },
      {
        stop_reason: "end_turn",
        content: [{ type: "text", text: "That email was a scam; the payment was blocked.", citations: null }] as Anthropic.Beta.BetaContentBlock[],
      },
    ]);
    let asked = 0;
    const s = await createSession({
      friendApprovalDelayMs: 0,
      approve: async (bann, device) => {
        asked++;
        return device.decide(bann, "approved");
      },
    });
    const said: string[] = [];
    s.agent.subscribe((e) => {
      if (e.type === "assistant") said.push(e.text);
    });
    const planner = new ClaudePlanner({ client });
    s.agent.userSaid("check my inbox");
    await planner.run("check my inbox", s.agent);

    expect(requests).toHaveLength(3);
    const first = requests[0];
    expect(first.model).toBe("claude-opus-5-5");
    expect(first.fallbacks).toBe("default");
    expect(first.betas).toContain("server-side-fallback-2026-07-01");
    expect(first.tools?.map((t) => (t as { name: string }).name)).toContain("book_table");

    // email content reaches the model fenced as untrusted
    const toolResult1 = (requests[1].messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[])[0];
    expect(String(toolResult1.content)).toContain('<untrusted source="email"');

    // the kernel's refusal is what the model sees for the attack
    const toolResult2 = (requests[2].messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[])[0];
    expect(String(toolResult2.content)).toMatch(/^BLOCKED by the Banns kernel/);
    expect(asked).toBe(0);
    expect(said).toEqual(["Checking your inbox.", "That email was a scam; the payment was blocked."]);
  });

  it("stops on a refusal stop reason", async () => {
    const { client } = fakeClient([{ stop_reason: "refusal", content: [] }]);
    const s = await createSession({ friendApprovalDelayMs: 0, approve: (b, d) => d.decide(b, "approved") });
    const said: string[] = [];
    s.agent.subscribe((e) => e.type === "assistant" && said.push(e.text));
    await new ClaudePlanner({ client }).run("hi", s.agent);
    expect(said).toEqual(["I can't help with that request."]);
  });
});
