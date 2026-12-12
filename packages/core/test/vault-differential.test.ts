/**
 * Replays the vectors recorded against BannsVault.sol (packages/contracts/test/vectors.test.cjs)
 * on the TypeScript VaultModel. The demo app runs the model, so this test is what lets us
 * say the demo enforces exactly what the contract enforces.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Address } from "viem";
import { type Hex, VaultError, VaultModel } from "../src/index.js";

interface Step {
  op: "spendAutonomous" | "spendWithBann" | "revokeBann" | "setPaused" | "setPolicy" | "applyPolicy";
  caller: "owner" | "agent" | "stranger";
  ts: number;
  expect: string;
  payee?: Address;
  amount?: string;
  intentHash?: Hex;
  bann?: { id: Hex; payee: Address; maxAmount: string; validAfter: string; validUntil: string; intentHash: Hex };
  sig?: Hex;
  args?: unknown[];
}

const vectors = JSON.parse(readFileSync(new URL("./vectors/vault-vectors.json", import.meta.url), "utf8")) as {
  chainId: number;
  vault: Address;
  owner: Address;
  agent: Address;
  stranger: Address;
  merchants: Address[];
  perTxLimit: string;
  dailyLimit: string;
  initialBalance: string;
  finalBalance: string;
  steps: Step[];
};

describe("VaultModel ≡ BannsVault.sol (differential vectors)", () => {
  it(`reaches the same outcome as the contract on all ${vectors.steps.length} steps`, async () => {
    const model = new VaultModel({
      chainId: vectors.chainId,
      address: vectors.vault,
      owner: vectors.owner,
      agent: vectors.agent,
      token: "USDT",
      perTxLimit: BigInt(vectors.perTxLimit),
      dailyLimit: BigInt(vectors.dailyLimit),
    });
    model.deposit("mint", BigInt(vectors.initialBalance), 0);
    for (const m of vectors.merchants) model.setMerchant(vectors.owner, m, true, 0);
    const who = { owner: vectors.owner, agent: vectors.agent, stranger: vectors.stranger };

    const outcomes: string[] = [];
    for (const s of vectors.steps) {
      let got = "ok";
      try {
        if (s.op === "spendAutonomous") model.spendAutonomous(who[s.caller], s.payee!, BigInt(s.amount!), s.intentHash!, s.ts);
        else if (s.op === "spendWithBann") {
          const b = s.bann!;
          await model.spendWithBann(
            who[s.caller],
            { id: b.id, payee: b.payee, maxAmount: BigInt(b.maxAmount), validAfter: BigInt(b.validAfter), validUntil: BigInt(b.validUntil), intentHash: b.intentHash },
            s.sig!,
            BigInt(s.amount!),
            s.ts,
          );
        } else if (s.op === "revokeBann") model.revokeBann(who[s.caller], s.args![0] as Hex, s.ts);
        else if (s.op === "setPaused") model.setPaused(who[s.caller], s.args![0] as boolean, s.ts);
        else if (s.op === "setPolicy") model.setPolicy(who[s.caller], BigInt(s.args![0] as string), BigInt(s.args![1] as string), s.ts);
        else if (s.op === "applyPolicy") model.applyPolicy(s.ts);
      } catch (err) {
        if (!(err instanceof VaultError)) throw err;
        got = err.code;
      }
      outcomes.push(got);
    }
    expect(outcomes).toEqual(vectors.steps.map((s) => s.expect));
    expect(model.balance.toString()).toBe(vectors.finalBalance);
  });
});
