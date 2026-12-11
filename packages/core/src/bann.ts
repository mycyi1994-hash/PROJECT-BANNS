/**
 * A *bann* is a public notice of intent. Before a Banns agent does anything that
 * cannot be undone (moving money, speaking for you, sharing your data, committing you
 * to a booking), it publishes a bann: exactly what it will do, for whom, for how much,
 * until when, and *why* (which inputs led it there). You either approve it with a
 * signature from your own device, or object.
 *
 * An approved bann is a mandate. The kernel executes an action only if it fits inside
 * the mandate's scope, so a confused or hijacked model cannot widen what you approved.
 */
import type { Address } from "viem";
import { type HybridSignature, type KeyBundle, type PublicIdentity, type VerifyPolicy, hybridSign, hybridVerify } from "./crypto.js";
import { type Hex, type Json, canonicalJson, randomHex, sha256Hex, utf8ToBytes } from "./util.js";

export type ActionKind =
  | "read" // look something up: search, read inbox, read calendar
  | "remember" // write to the user's private memory
  | "reduce" // only reduces exposure: cancel a subscription, revoke an allowance
  | "share" // disclose user data to a third party (incl. friends' agents)
  | "communicate" // speak for the user: message, email, phone call
  | "commit" // create an obligation: booking without payment
  | "pay"; // move money

export type SourceKind = "user" | "system" | "memory" | "calendar" | "web" | "email" | "a2a" | "merchant";

export interface Provenance {
  source: SourceKind;
  /** Human-readable origin, e.g. "email from customs@dhl-express-hk.co" */
  origin: string;
  trusted: boolean;
}

export interface TaintFinding {
  arg: string;
  value: string;
  /** Untrusted sources the value was found in. */
  sources: Provenance[];
  severity: "warn" | "block";
  message: string;
}

export interface InjectionSignal {
  rule: string;
  excerpt: string;
  weight: number;
}

export type Scope =
  | {
      kind: "pay";
      chainId: number;
      vault: Address;
      token: string;
      payee: Address;
      payeeName: string;
      /** Base units (18 decimals), as decimal string. */
      maxAmount: string;
    }
  | { kind: "communicate"; channel: "message" | "email" | "call" | "a2a"; to: string; contentHash: Hex }
  | { kind: "share"; with: string; fields: string[] }
  | { kind: "commit"; counterparty: string; reference: string };

export type RiskLevel = "low" | "medium" | "high" | "critical";

export interface Bann {
  v: 1;
  id: Hex;
  createdAt: number;
  expiresAt: number;
  principal: string; // the user's identity id
  agent: string; // the agent's identity id
  tool: string;
  kind: ActionKind;
  title: string;
  summary: string;
  params: Record<string, Json>;
  scope: Scope;
  provenance: {
    requestedBy: "user" | "agent";
    sources: Provenance[];
    taint: TaintFinding[];
  };
  risk: { level: RiskLevel; reasons: string[] };
}

export type BannDecision = "approved" | "objected";

export interface Approval {
  bannId: Hex;
  intentHash: Hex;
  decision: BannDecision;
  at: number;
  signature: HybridSignature;
  /** For `pay` scope: EIP-712 signature the on-chain vault verifies. */
  eip712?: Hex;
}

export function newBannId(): Hex {
  return randomHex(32);
}

/** The intent hash commits to every field of the bann, including provenance and taint. */
export function intentHash(bann: Bann): Hex {
  return sha256Hex(canonicalJson(bann));
}

function approvalMessage(intent: Hex, decision: BannDecision, at: number): Uint8Array {
  return utf8ToBytes(`banns/approval/v1|${intent}|${decision}|${at}`);
}

/** Runs on the *user's device*: the agent never holds these keys. */
export function signDecision(user: KeyBundle, bann: Bann, decision: BannDecision, at: number): Omit<Approval, "eip712"> {
  const intent = intentHash(bann);
  return {
    bannId: bann.id,
    intentHash: intent,
    decision,
    at,
    signature: hybridSign(user, approvalMessage(intent, decision, at)),
  };
}

export function verifyApproval(
  user: PublicIdentity,
  bann: Bann,
  approval: Approval,
  policy?: VerifyPolicy,
): { ok: boolean; reason?: string } {
  if (approval.bannId !== bann.id) return { ok: false, reason: "approval is for a different bann" };
  const intent = intentHash(bann);
  if (approval.intentHash !== intent) return { ok: false, reason: "bann was modified after approval" };
  const res = hybridVerify(user, approvalMessage(intent, approval.decision, approval.at), approval.signature, policy);
  if (!res.ok) {
    const bad = res.checked.filter((c) => !c.ok).map((c) => `${c.alg}: ${c.reason}`).join(", ");
    return { ok: false, reason: `signature check failed (${bad})` };
  }
  return { ok: true };
}

export function contentHash(text: string): Hex {
  return sha256Hex(text);
}

/** EIP-712 definition shared with BannsVault.sol. Keep the two in sync. */
export const BANN_EIP712_TYPES = {
  Bann: [
    { name: "id", type: "bytes32" },
    { name: "payee", type: "address" },
    { name: "maxAmount", type: "uint256" },
    { name: "validAfter", type: "uint64" },
    { name: "validUntil", type: "uint64" },
    { name: "intentHash", type: "bytes32" },
  ],
} as const;

export interface OnchainBann {
  id: Hex;
  payee: Address;
  maxAmount: bigint;
  validAfter: bigint;
  validUntil: bigint;
  intentHash: Hex;
}

export function eip712Domain(chainId: number, vault: Address) {
  return { name: "BannsVault", version: "1", chainId, verifyingContract: vault } as const;
}

export function toOnchainBann(bann: Bann): OnchainBann {
  if (bann.scope.kind !== "pay") throw new Error("only pay-scoped banns are enforced on-chain");
  return {
    id: bann.id,
    payee: bann.scope.payee,
    maxAmount: BigInt(bann.scope.maxAmount),
    validAfter: BigInt(bann.createdAt),
    validUntil: BigInt(bann.expiresAt),
    intentHash: intentHash(bann),
  };
}
