/**
 * Replays the vectors recorded against BannsVault.sol (packages/contracts/test/vectors.test.cjs)
 * on the TypeScript VaultModel. The demo app runs the model, so this test is what lets us
 * say the demo enforces exactly what the contract enforces.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Address } from "viem";
import { type Hex, type OnchainBann, type Rules, VaultError, VaultModel } from "../src/index.js";

interface Step {
  op: string;
  caller: "owner" | "agent" | "stranger";
  inner?: string;
  returned?: string;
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
  refusals: number;
  steps: Step[];
};

type RawBann = { id: Hex; payee: Address; maxAmount: string; validAfter: string; validUntil: string; intentHash: Hex };
type RawRules = { cooldown: number; maxLeverage: number; quietStart: number; quietEnd: number; maxMargin: string; dailyLoss: string; maxSlippageBps: number };
type RawOrder = { id: Hex; venue: Address; market: Hex; long: boolean; margin: string; leverage: number };

const toBann = (b: RawBann): OnchainBann => ({ id: b.id, payee: b.payee, maxAmount: BigInt(b.maxAmount), validAfter: BigInt(b.validAfter), validUntil: BigInt(b.validUntil), intentHash: b.intentHash });
const toRules = (r: RawRules): Rules => ({ ...r, maxMargin: BigInt(r.maxMargin), dailyLoss: BigInt(r.dailyLoss) });
const toOrder = (o: RawOrder) => ({ ...o, margin: BigInt(o.margin) });

/** One call to the model, by the contract function's name. */
async function call(model: VaultModel, op: string, caller: Address, args: unknown[], s: Step) {
  const a = args as never[];
  switch (op) {
    case "spendAutonomous":
      return model.spendAutonomous(caller, a[0], BigInt(a[1]), a[2], s.ts);
    case "revokeBann":
      return model.revokeBann(caller, a[0], s.ts);
    case "setPaused":
      return model.setPaused(caller, a[0], s.ts);
    case "setPolicy":
      return model.setPolicy(caller, BigInt(a[0]), BigInt(a[1]), s.ts);
    case "applyPolicy":
      return model.applyPolicy(s.ts);
    case "setVenue":
      return model.setVenue(caller, a[0], a[1], s.ts);
    case "setMarket":
      return model.setMarket(caller, a[0], a[1], a[2], s.ts);
    case "setRules":
      return model.setRules(caller, toRules(a[0]), s.ts);
    case "applyRules":
      return model.applyRules(s.ts);
    case "cancelRules":
      return model.cancelRules(caller, s.ts);
    case "openOrder":
      return model.openOrder(caller, toOrder(a[0]), s.ts);
    case "closeOrder":
      return model.closeOrder(caller, a[0], BigInt(s.returned ?? "0"), s.ts);
    case "closeOrderAtLeast":
      return model.closeOrderAtLeast(caller, a[0], BigInt(s.returned ?? "0"), BigInt(a[1]), s.ts);
    case "writeOff":
      return model.writeOff(caller, a[0], s.ts);
    case "setOwner":
      return model.setOwner(caller, a[0], s.ts);
    case "setAgent":
      return model.setAgent(caller, a[0], s.ts);
    case "applyAgent":
      return model.applyAgent(s.ts);
    case "cancelAgent":
      return model.cancelAgent(caller, s.ts);
    case "setWithdrawDelay":
      return model.setWithdrawDelay(caller, Number(a[0]), s.ts);
    case "applyWithdrawDelay":
      return model.applyWithdrawDelay(s.ts);
    case "requestWithdraw":
      return model.requestWithdraw(caller, a[0], BigInt(a[1]), s.ts);
    case "cancelWithdraw":
      return model.cancelWithdraw(caller, s.ts);
    case "withdraw":
      return model.withdraw(caller, a[0], BigInt(a[1]), s.ts);
    case "announceBann":
      return model.announceBann(toBann(a[0]), a[1], s.ts);
    default:
      throw new Error(`The replay does not know ${op}.`);
  }
}

describe("VaultModel ≡ BannsVault.sol (differential vectors)", () => {
  it(`reaches the same outcome as the contract on all ${vectors.steps.length} steps, order gate, withdrawal delay and attempt included`, async () => {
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
        else if (s.op === "spendWithBann") await model.spendWithBann(who[s.caller], toBann(s.bann!), s.sig!, BigInt(s.amount!), s.ts);
        else if (s.op === "attempt") {
          const before = model.refusals;
          const went = await model.attempt(who[s.caller], (as) => call(model, s.inner!, as, s.args ?? [], s), s.ts);
          const reason = model.events[model.events.length - 1];
          got = went ? "ok" : `refused:${reason.name === "Refused" ? reason.reason : "?"}`;
          expect(model.refusals - before).toBe(went ? 0 : 1);
        } else await call(model, s.op, who[s.caller], s.args ?? [], s);
      } catch (err) {
        if (!(err instanceof VaultError)) throw err;
        got = err.code;
      }
      outcomes.push(got);
    }
    expect(outcomes).toEqual(vectors.steps.map((s) => s.expect));
    expect(model.balance.toString()).toBe(vectors.finalBalance);
    expect(model.refusals).toBe(vectors.refusals);
  });
});
