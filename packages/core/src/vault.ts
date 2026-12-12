/**
 * VaultModel: a line-by-line TypeScript mirror of contracts/BannsVault.sol.
 *
 * The browser demo runs this model; the contract test suite replays the same signed
 * mandates against the Solidity contract and checks that both accept and reject the
 * same things (see packages/contracts/test/differential.test.cjs).
 *
 * Two spending lanes:
 *  1. Autonomous lane: small payments to allowlisted merchants, within a per-payment
 *     limit and a daily budget. No signature needed: this is your "pocket money" for
 *     the agent.
 *  2. Mandate lane: anything else needs an owner-signed EIP-712 bann. Each bann is
 *     single-use, time-boxed, payee-bound and amount-capped, and the owner can revoke
 *     it at any time before it is used.
 *
 * Lowering a limit is instant and raising one waits a day, as in the contract. The model
 * does not cover the contract's order gate, withdrawal delay or `attempt`.
 */
import type { Address } from "viem";
import { recoverTypedDataAddress, getAddress } from "viem";
import { BANN_EIP712_TYPES, type OnchainBann, eip712Domain } from "./bann.js";
import type { Hex } from "./util.js";

export type VaultErrorCode =
  | "NotOwner"
  | "NotAgent"
  | "Paused"
  | "PayeeNotAllowed"
  | "OverTxLimit"
  | "OverDailyLimit"
  | "BannNotYetValid"
  | "BannExpired"
  | "BannIsRevoked"
  | "BannUsed"
  | "BadSignature"
  | "OverBannLimit"
  | "InsufficientBalance"
  | "NoPendingPolicy"
  | "PolicyLocked";

export class VaultError extends Error {
  constructor(public readonly code: VaultErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "VaultError";
  }
}

export type VaultEvent =
  | { name: "AutonomousSpend"; payee: Address; amount: bigint; intentHash: Hex; at: number }
  | { name: "BannExecuted"; id: Hex; payee: Address; amount: bigint; intentHash: Hex; at: number }
  | { name: "BannRevoked"; id: Hex; at: number }
  | { name: "PolicyUpdated"; perTxLimit: bigint; dailyLimit: bigint; at: number }
  | { name: "PolicyQueued"; perTxLimit: bigint; dailyLimit: bigint; effectiveAt: number; at: number }
  | { name: "MerchantSet"; merchant: Address; allowed: boolean; at: number }
  | { name: "PausedSet"; paused: boolean; at: number }
  | { name: "Deposit"; from: string; amount: bigint; at: number }
  | { name: "AuditAnchored"; root: Hex; seq: bigint; at: number };

export interface VaultConfig {
  chainId: number;
  address: Address;
  owner: Address;
  agent: Address;
  token: string;
  perTxLimit: bigint;
  dailyLimit: bigint;
}

const DAY = 86_400;

export class VaultModel {
  readonly chainId: number;
  readonly address: Address;
  readonly token: string;
  owner: Address;
  agent: Address;
  perTxLimit: bigint;
  dailyLimit: bigint;
  /** A raise of the limits that is waiting out its day. */
  pendingPolicy: { perTxLimit: bigint; dailyLimit: bigint; at: number } | null = null;
  paused = false;
  balance = 0n;
  spentToday = 0n;
  dayIndex = 0;
  readonly merchants = new Set<string>();
  readonly used = new Set<string>();
  readonly revoked = new Set<string>();
  readonly events: VaultEvent[] = [];
  private txCounter = 0;

  constructor(cfg: VaultConfig) {
    this.chainId = cfg.chainId;
    this.address = getAddress(cfg.address);
    this.token = cfg.token;
    this.owner = getAddress(cfg.owner);
    this.agent = getAddress(cfg.agent);
    this.perTxLimit = cfg.perTxLimit;
    this.dailyLimit = cfg.dailyLimit;
  }

  private emit(e: VaultEvent): Hex {
    this.events.push(e);
    this.txCounter += 1;
    return `0x${this.txCounter.toString(16).padStart(64, "0")}` as Hex;
  }

  private onlyOwner(caller: Address) {
    if (getAddress(caller) !== this.owner) throw new VaultError("NotOwner");
  }

  private onlyAgent(caller: Address) {
    if (getAddress(caller) !== this.agent) throw new VaultError("NotAgent");
  }

  private rollDay(now: number) {
    const d = Math.floor(now / DAY);
    if (d !== this.dayIndex) {
      this.dayIndex = d;
      this.spentToday = 0n;
    }
  }

  deposit(from: string, amount: bigint, now: number): Hex {
    this.balance += amount;
    return this.emit({ name: "Deposit", from, amount, at: now });
  }

  /** Lowering the limits applies at once. Raising either one is queued for a day. */
  setPolicy(caller: Address, perTxLimit: bigint, dailyLimit: bigint, now: number): Hex {
    this.onlyOwner(caller);
    if (perTxLimit <= this.perTxLimit && dailyLimit <= this.dailyLimit) {
      this.perTxLimit = perTxLimit;
      this.dailyLimit = dailyLimit;
      this.pendingPolicy = null;
      return this.emit({ name: "PolicyUpdated", perTxLimit, dailyLimit, at: now });
    }
    this.pendingPolicy = { perTxLimit, dailyLimit, at: now + DAY };
    return this.emit({ name: "PolicyQueued", perTxLimit, dailyLimit, effectiveAt: now + DAY, at: now });
  }

  /** Put queued limits into force once their day has passed. Anyone may call it. */
  applyPolicy(now: number): Hex {
    const p = this.pendingPolicy;
    if (!p) throw new VaultError("NoPendingPolicy");
    if (now < p.at) throw new VaultError("PolicyLocked");
    this.perTxLimit = p.perTxLimit;
    this.dailyLimit = p.dailyLimit;
    this.pendingPolicy = null;
    return this.emit({ name: "PolicyUpdated", perTxLimit: p.perTxLimit, dailyLimit: p.dailyLimit, at: now });
  }

  setMerchant(caller: Address, merchant: Address, allowed: boolean, now: number): Hex {
    this.onlyOwner(caller);
    const m = getAddress(merchant);
    if (allowed) this.merchants.add(m);
    else this.merchants.delete(m);
    return this.emit({ name: "MerchantSet", merchant: m, allowed, at: now });
  }

  setPaused(caller: Address, paused: boolean, now: number): Hex {
    this.onlyOwner(caller);
    this.paused = paused;
    return this.emit({ name: "PausedSet", paused, at: now });
  }

  revokeBann(caller: Address, id: Hex, now: number): Hex {
    this.onlyOwner(caller);
    this.revoked.add(id.toLowerCase());
    return this.emit({ name: "BannRevoked", id, at: now });
  }

  isMerchant(addr: Address): boolean {
    return this.merchants.has(getAddress(addr));
  }

  remainingToday(now: number): bigint {
    const d = Math.floor(now / DAY);
    const spent = d === this.dayIndex ? this.spentToday : 0n;
    return this.dailyLimit > spent ? this.dailyLimit - spent : 0n;
  }

  spendAutonomous(caller: Address, payee: Address, amount: bigint, intentHash: Hex, now: number): Hex {
    this.onlyAgent(caller);
    if (this.paused) throw new VaultError("Paused");
    if (!this.isMerchant(payee)) throw new VaultError("PayeeNotAllowed");
    if (amount > this.perTxLimit) throw new VaultError("OverTxLimit");
    this.rollDay(now);
    if (this.spentToday + amount > this.dailyLimit) throw new VaultError("OverDailyLimit");
    if (amount > this.balance) throw new VaultError("InsufficientBalance");
    this.spentToday += amount;
    this.balance -= amount;
    return this.emit({ name: "AutonomousSpend", payee: getAddress(payee), amount, intentHash, at: now });
  }

  async spendWithBann(caller: Address, bann: OnchainBann, ownerSig: Hex, amount: bigint, now: number): Promise<Hex> {
    this.onlyAgent(caller);
    if (this.paused) throw new VaultError("Paused");
    const id = bann.id.toLowerCase();
    if (BigInt(now) < bann.validAfter) throw new VaultError("BannNotYetValid");
    if (BigInt(now) > bann.validUntil) throw new VaultError("BannExpired");
    if (this.revoked.has(id)) throw new VaultError("BannIsRevoked");
    if (this.used.has(id)) throw new VaultError("BannUsed");
    let signer: Address;
    try {
      signer = await recoverTypedDataAddress({
        domain: eip712Domain(this.chainId, this.address),
        types: BANN_EIP712_TYPES,
        primaryType: "Bann",
        message: bann,
        signature: ownerSig,
      });
    } catch {
      throw new VaultError("BadSignature");
    }
    if (getAddress(signer) !== this.owner) throw new VaultError("BadSignature");
    if (amount > bann.maxAmount) throw new VaultError("OverBannLimit");
    if (amount > this.balance) throw new VaultError("InsufficientBalance");
    this.used.add(id);
    this.balance -= amount;
    return this.emit({ name: "BannExecuted", id: bann.id, payee: getAddress(bann.payee), amount, intentHash: bann.intentHash, at: now });
  }

  anchorAudit(caller: Address, root: Hex, seq: bigint, now: number): Hex {
    if (getAddress(caller) !== this.agent && getAddress(caller) !== this.owner) throw new VaultError("NotAgent");
    return this.emit({ name: "AuditAnchored", root, seq, at: now });
  }
}
