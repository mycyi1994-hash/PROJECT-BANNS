import type { Rule, Vault } from "./model";

/* ------------------------------------------------------------------ *
 * What the visitor's vault on the testnet should hold, given the     *
 * rules in the app. Kept apart from onchain.ts so the Rules page can *
 * work it out without loading the wallet library.                    *
 * ------------------------------------------------------------------ */

export type Wanted = {
  /** Seconds. */
  cooldown: number;
  maxLeverage: number;
  /** Minutes after midnight UTC, as the contract counts them. */
  quietStart: number;
  quietEnd: number;
  /** Whole stablecoins; 0 means no cap. */
  dailyLoss: number;
  daily: number;
  paused: boolean;
};

/** Late-night rules end at 7 in the morning, as the app's own check does. */
const NIGHT_ENDS = 7;

export function wanted(rules: Rule[], vault: Vault, tzOffset = new Date().getTimezoneOffset()): Wanted {
  // A rule whose removal was asked for is already off the chain's list: the vault makes loosening wait a day, as the app does.
  const value = (k: Rule["kind"]) => rules.find((r) => r.kind === k && r.status === "active")?.value;
  const utc = (hour: number) => (((hour * 60 + tzOffset) % 1440) + 1440) % 1440;
  const night = value("night");
  return {
    cooldown: Math.round((value("cooldown") ?? 0) * 60),
    maxLeverage: Math.round(value("leverage") ?? 0),
    quietStart: night === undefined ? 0 : utc(night),
    quietEnd: night === undefined ? 0 : utc(NIGHT_ENDS),
    dailyLoss: Math.round(value("loss-limit") ?? 0),
    daily: Math.round(vault.pendingLimit?.value ?? vault.dailyLimit),
    paused: vault.paused,
  };
}

/** Where the vault stands against what the app holds. */
export type Sync = { kind: "synced" } | { kind: "waiting"; at: number } | { kind: "apply" } | { kind: "sign" };
