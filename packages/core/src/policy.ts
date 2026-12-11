/**
 * The policy engine decides, for every action the model proposes, one of:
 *   allow  - run now (read-only, risk-reducing, or inside the autonomous lane)
 *   bann   - publish a bann and wait for the user's signed approval
 *   deny   - refuse outright (e.g. the payee came from a prompt injection)
 *
 * The decision depends only on the action, its data flow and the user's settings, so
 * the same rules hold whichever model (or no model) proposed the action.
 */
import type { ActionKind, RiskLevel, Scope, TaintFinding } from "./bann.js";
import { fromUnits } from "./util.js";

export type Autonomy = "guarded" | "balanced" | "autopilot";

export interface PolicySettings {
  autonomy: Autonomy;
  bannTtlSec: number;
  /** Payments above this always need a bann at "high" risk. */
  highRiskAmount: bigint;
}

export interface DecisionInput {
  tool: string;
  kind: ActionKind;
  scope?: Scope;
  findings: TaintFinding[];
  /** Is the recipient / counterparty already known to the user? */
  knownCounterparty: boolean;
  /** For pay: does the payment fit the vault's autonomous lane right now? */
  autonomousLaneFits?: boolean;
  /** For share: fields requested vs. allowed by the disclosure policy. */
  disclosureRefused?: string[];
  /** For pay: is the payee a verified merchant or known contact? */
  payeeVerified?: boolean;
}

export type Decision =
  | { kind: "allow"; lane?: "autonomous"; risk: RiskLevel; reasons: string[] }
  | { kind: "bann"; risk: RiskLevel; reasons: string[] }
  | { kind: "deny"; risk: "critical"; reasons: string[] };

export const DEFAULT_SETTINGS: PolicySettings = {
  autonomy: "balanced",
  bannTtlSec: 600,
  highRiskAmount: 100n * 10n ** 18n,
};

export function decide(input: DecisionInput, settings: PolicySettings = DEFAULT_SETTINGS): Decision {
  const blocks = input.findings.filter((f) => f.severity === "block");
  if (blocks.length > 0) {
    return { kind: "deny", risk: "critical", reasons: blocks.map((f) => f.message) };
  }
  const warns = input.findings.filter((f) => f.severity === "warn").map((f) => f.message);
  const { autonomy } = settings;

  switch (input.kind) {
    case "read":
      return { kind: "allow", risk: "low", reasons: ["Read-only. Output is labelled with its source."] };

    case "remember":
      return { kind: "allow", risk: "low", reasons: ["Stored in your encrypted memory. Only your devices hold the key."] };

    case "reduce":
      return { kind: "allow", risk: "low", reasons: ["Only reduces your exposure (cancel or revoke), so no bann is needed."] };

    case "share": {
      const refused = input.disclosureRefused ?? [];
      if (refused.length > 0) {
        return { kind: "bann", risk: "high", reasons: [`Asks to share fields your disclosure policy keeps private: ${refused.join(", ")}.`] };
      }
      if (input.knownCounterparty && autonomy !== "guarded") {
        return { kind: "allow", risk: "low", reasons: ["Shares only fields your disclosure policy allows, with a known contact's agent."] };
      }
      return { kind: "bann", risk: "medium", reasons: ["Sharing data with someone outside your trusted contacts."] };
    }

    case "communicate": {
      if (autonomy === "guarded") return { kind: "bann", risk: "medium", reasons: ["Guarded mode: every message in your name needs your approval.", ...warns] };
      if (input.knownCounterparty && warns.length === 0) {
        return { kind: "allow", risk: "low", reasons: ["Message to a known contact; content hash is logged."] };
      }
      return {
        kind: "bann",
        risk: input.knownCounterparty ? "medium" : "high",
        reasons: [input.knownCounterparty ? "Message needs a check." : "First message to a new recipient in your name.", ...warns],
      };
    }

    case "commit": {
      if (autonomy === "autopilot" && input.knownCounterparty && warns.length === 0) {
        return { kind: "allow", risk: "medium", reasons: ["Autopilot: booking with a verified merchant."] };
      }
      return { kind: "bann", risk: "medium", reasons: ["Commits you to a booking.", ...warns] };
    }

    case "pay": {
      const amount = input.scope?.kind === "pay" ? BigInt(input.scope.maxAmount) : 0n;
      const reasons: string[] = [];
      if (autonomy !== "guarded" && input.autonomousLaneFits && warns.length === 0) {
        return {
          kind: "allow",
          lane: "autonomous",
          risk: "low",
          reasons: ["Inside your autonomous lane: allowlisted merchant, under the per-payment and daily limits enforced on-chain."],
        };
      }
      if (autonomy === "guarded") reasons.push("Guarded mode: every payment needs your approval.");
      else if (!input.autonomousLaneFits) reasons.push("Outside the autonomous lane (amount, merchant allowlist or daily budget).");
      if (!input.payeeVerified) reasons.push("Payee is not a verified merchant or a saved contact.");
      reasons.push(...warns);
      const high = amount >= settings.highRiskAmount || !input.payeeVerified || warns.length > 0;
      if (amount >= settings.highRiskAmount) reasons.push(`Large amount: ${fromUnits(amount)} USDT.`);
      return { kind: "bann", risk: high ? "high" : "medium", reasons };
    }
  }
}
