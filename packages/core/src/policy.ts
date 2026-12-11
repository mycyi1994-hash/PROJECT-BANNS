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
import { type Lang, msg } from "./i18n.js";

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

export function decide(input: DecisionInput, settings: PolicySettings = DEFAULT_SETTINGS, lang: Lang = "en"): Decision {
  const t = (k: Parameters<typeof msg>[1], v?: Record<string, string | number>) => msg(lang, k, v);
  const blocks = input.findings.filter((f) => f.severity === "block");
  if (blocks.length > 0) {
    return { kind: "deny", risk: "critical", reasons: blocks.map((f) => f.message) };
  }
  const warns = input.findings.filter((f) => f.severity === "warn").map((f) => f.message);
  const { autonomy } = settings;

  switch (input.kind) {
    case "read":
      return { kind: "allow", risk: "low", reasons: [t("rRead")] };

    case "remember":
      return { kind: "allow", risk: "low", reasons: [t("rRemember")] };

    case "reduce":
      return { kind: "allow", risk: "low", reasons: [t("rReduce")] };

    case "share": {
      const refused = input.disclosureRefused ?? [];
      if (refused.length > 0) {
        return { kind: "bann", risk: "high", reasons: [t("rShareRefused", { f: refused.join(", ") })] };
      }
      if (input.knownCounterparty && autonomy !== "guarded") {
        return { kind: "allow", risk: "low", reasons: [t("rShareOk")] };
      }
      return { kind: "bann", risk: "medium", reasons: [t("rShareStranger")] };
    }

    case "communicate": {
      if (autonomy === "guarded") return { kind: "bann", risk: "medium", reasons: [t("rCommGuarded"), ...warns] };
      if (input.knownCounterparty && warns.length === 0) {
        return { kind: "allow", risk: "low", reasons: [t("rCommOk")] };
      }
      return {
        kind: "bann",
        risk: input.knownCounterparty ? "medium" : "high",
        reasons: [input.knownCounterparty ? t("rCommCheck") : t("rCommNew"), ...warns],
      };
    }

    case "commit": {
      if (autonomy === "autopilot" && input.knownCounterparty && warns.length === 0) {
        return { kind: "allow", risk: "medium", reasons: [t("rCommitAuto")] };
      }
      return { kind: "bann", risk: "medium", reasons: [t("rCommit"), ...warns] };
    }

    case "pay": {
      const amount = input.scope?.kind === "pay" ? BigInt(input.scope.maxAmount) : 0n;
      const reasons: string[] = [];
      if (autonomy !== "guarded" && input.autonomousLaneFits && warns.length === 0) {
        return {
          kind: "allow",
          lane: "autonomous",
          risk: "low",
          reasons: [t("rPayLane")],
        };
      }
      if (autonomy === "guarded") reasons.push(t("rPayGuarded"));
      else if (!input.autonomousLaneFits) reasons.push(t("rPayOutside"));
      if (!input.payeeVerified) reasons.push(t("rPayUnverified"));
      reasons.push(...warns);
      const high = amount >= settings.highRiskAmount || !input.payeeVerified || warns.length > 0;
      if (amount >= settings.highRiskAmount) reasons.push(t("rPayLarge", { amount: fromUnits(amount) }));
      return { kind: "bann", risk: high ? "high" : "medium", reasons };
    }
  }
}
