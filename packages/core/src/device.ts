/**
 * The user's device: the only place the user's keys live. In production this is the
 * phone's secure enclave (passkey for the EIP-712 smart-account signature, an app key
 * for the post-quantum signature). The agent never sees these keys; it only receives
 * signed approvals.
 */
import { privateKeyToAccount } from "viem/accounts";
import { type Approval, type Bann, type BannDecision, BANN_EIP712_TYPES, eip712Domain, signDecision, toOnchainBann } from "./bann.js";
import type { KeyBundle } from "./crypto.js";
import type { Hex } from "./util.js";

export class UserDevice {
  constructor(readonly keys: KeyBundle) {}

  get identity() {
    return this.keys.identity;
  }

  async decide(bann: Bann, decision: BannDecision, at = Math.floor(Date.now() / 1000)): Promise<Approval> {
    const base = signDecision(this.keys, bann, decision, at);
    if (decision !== "approved" || bann.scope.kind !== "pay") return base;
    const account = privateKeyToAccount(this.keys.evmPrivateKey);
    const eip712: Hex = await account.signTypedData({
      domain: eip712Domain(bann.scope.chainId, bann.scope.vault),
      types: BANN_EIP712_TYPES,
      primaryType: "Bann",
      message: toOnchainBann(bann),
    });
    return { ...base, eip712 };
  }
}
