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
 * Lowering a limit is instant and raising one waits a day (or the withdrawal delay), as in the contract. The model also
 * covers the order gate (trading rules, venues and markets, the loss the vault measures), the
 * withdrawal delay and `attempt`. A venue is outside the vault, so what it takes on opening and
 * what it sends back on closing are inputs; so are spot fills, which the model does not price.
 */
import type { Address } from "viem";
import { getAddress, hashTypedData, recoverTypedDataAddress } from "viem";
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
  | "PolicyLocked"
  | "ZeroAddress"
  | "VenueNotAllowed"
  | "MarketNotAllowed"
  | "OrderExists"
  | "OrderNotOpen"
  | "CooldownActive"
  | "QuietHours"
  | "OverLeverage"
  | "OverMargin"
  | "OverDailyLoss"
  | "BadRules"
  | "NoPendingRules"
  | "RulesLocked"
  | "BadDelay"
  | "NoPendingDelay"
  | "DelayLocked"
  | "WithdrawNotRequested"
  | "WithdrawLocked"
  | "TooManyOrders"
  | "ReturnedTooLittle"
  | "NoPendingAgent"
  | "AgentLocked";

/** The owner's trading rules, as in the contract. Zero switches a rule off. */
export interface Rules {
  cooldown: number;
  maxLeverage: number;
  quietStart: number;
  quietEnd: number;
  maxMargin: bigint;
  dailyLoss: bigint;
  maxSlippageBps: number;
}

export const NO_RULES: Rules = { cooldown: 0, maxLeverage: 0, quietStart: 0, quietEnd: 0, maxMargin: 0n, dailyLoss: 0n, maxSlippageBps: 0 };

export interface OrderRequest {
  id: Hex;
  venue: Address;
  market: Hex;
  long: boolean;
  margin: bigint;
  leverage: number;
}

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
  | { name: "AuditAnchored"; root: Hex; seq: bigint; at: number }
  | { name: "RulesSet"; rules: Rules; at: number }
  | { name: "RulesQueued"; rules: Rules; effectiveAt: number; at: number }
  | { name: "RulesCancelled"; at: number }
  | { name: "VenueSet"; venue: Address; allowed: boolean; usableFrom: number; at: number }
  | { name: "MarketSet"; venue: Address; market: Hex; allowed: boolean; usableFrom: number; at: number }
  | { name: "AgentSet"; agent: Address; at: number }
  | { name: "AgentQueued"; agent: Address; effectiveAt: number; at: number }
  | { name: "AgentCancelled"; at: number }
  | { name: "OrderOpened"; id: Hex; venue: Address; market: Hex; margin: bigint; leverage: number; at: number }
  | { name: "OrderClosed"; id: Hex; returned: bigint; loss: bigint; at: number }
  | { name: "WithdrawDelaySet"; delay: number; at: number }
  | { name: "WithdrawDelayQueued"; delay: number; effectiveAt: number; at: number }
  | { name: "WithdrawRequested"; to: Address; amount: bigint; readyAt: number; at: number }
  | { name: "WithdrawCancelled"; at: number }
  | { name: "Withdrawn"; to: Address; amount: bigint; at: number }
  | { name: "BannAnnounced"; id: Hex; usableFrom: number; at: number }
  | { name: "OwnerSet"; owner: Address; at: number }
  | { name: "Refused"; reason: VaultErrorCode; at: number };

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
const ZERO = "0x0000000000000000000000000000000000000000";
const MAX_WITHDRAW_DELAY = 30 * DAY;
/** How many orders can be open at once. */
export const MAX_OPEN_ORDERS = 5;
const capKept = (n: bigint | number, o: bigint | number) => BigInt(o) === 0n || (BigInt(n) !== 0n && BigInt(n) <= BigInt(o));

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

  rules: Rules = { ...NO_RULES };
  pendingRules: { rules: Rules; at: number } | null = null;
  cooldownUntil = 0;
  lossToday = 0n;
  /** When each venue becomes usable; absent if it is not allowlisted. */
  readonly venueSince = new Map<string, number>();
  /** When each market at a venue becomes usable, by `venue:market`; absent if it is not allowlisted. */
  readonly marketSince = new Map<string, number>();
  readonly orders = new Map<string, { venue: Address; margin: bigint; open: boolean }>();
  /** Margin of all open orders together, and how many are open. */
  openMargin = 0n;
  openCount = 0;
  /** A new agent key the owner named, and when it takes over. */
  pendingAgent: { agent: Address; at: number } | null = null;

  withdrawDelay = 0;
  pendingWithdrawDelay: { delay: number; at: number } | null = null;
  lockedSince = 0;
  pendingWithdrawal: { to: Address; amount: bigint; readyAt: number } | null = null;
  readonly announcedAt = new Map<string, number>();

  refusals = 0;
  /** Who is calling while `attempt` runs a call: the agent. */
  private acting: Address | null = null;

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

  private sender(caller: Address): Address {
    return this.acting ?? getAddress(caller);
  }

  private onlyOwner(caller: Address) {
    if (this.sender(caller) !== this.owner) throw new VaultError("NotOwner");
  }

  private onlyAgent(caller: Address) {
    if (this.sender(caller) !== this.agent) throw new VaultError("NotAgent");
  }

  private rollDay(now: number) {
    const d = Math.floor(now / DAY);
    if (d !== this.dayIndex) {
      this.dayIndex = d;
      this.spentToday = 0n;
      this.lossToday = 0n;
    }
  }

  /** How long anything that lets more money out has to wait. */
  private loosenDelay(): number {
    return this.withdrawDelay > DAY ? this.withdrawDelay : DAY;
  }

  deposit(from: string, amount: bigint, now: number): Hex {
    this.balance += amount;
    return this.emit({ name: "Deposit", from, amount, at: now });
  }

  /** Lowering applies at once, also beside a raise in the same call. Raising either one is queued. */
  setPolicy(caller: Address, perTxLimit: bigint, dailyLimit: bigint, now: number): Hex {
    this.onlyOwner(caller);
    if (perTxLimit < this.perTxLimit) this.perTxLimit = perTxLimit;
    if (dailyLimit < this.dailyLimit) this.dailyLimit = dailyLimit;
    const set = this.emit({ name: "PolicyUpdated", perTxLimit: this.perTxLimit, dailyLimit: this.dailyLimit, at: now });
    if (perTxLimit === this.perTxLimit && dailyLimit === this.dailyLimit) {
      this.pendingPolicy = null;
      return set;
    }
    const at = now + this.loosenDelay();
    this.pendingPolicy = { perTxLimit, dailyLimit, at };
    return this.emit({ name: "PolicyQueued", perTxLimit, dailyLimit, effectiveAt: at, at: now });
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
    if (this.withdrawDelay !== 0) {
      // A signed payment is money leaving on the owner's word, so it waits like a withdrawal.
      const seen = this.announcedAt.get(this.digest(bann)) ?? 0;
      if (seen <= this.lockedSince || now < seen + this.withdrawDelay) throw new VaultError("WithdrawLocked");
    }
    if (amount > bann.maxAmount) throw new VaultError("OverBannLimit");
    if (amount > this.balance) throw new VaultError("InsufficientBalance");
    this.used.add(id);
    this.balance -= amount;
    return this.emit({ name: "BannExecuted", id: bann.id, payee: getAddress(bann.payee), amount, intentHash: bann.intentHash, at: now });
  }

  private digest(bann: OnchainBann): string {
    return hashTypedData({ domain: eip712Domain(this.chainId, this.address), types: BANN_EIP712_TYPES, primaryType: "Bann", message: bann }).toLowerCase();
  }

  private async ownerSigned(bann: OnchainBann, sig: Hex): Promise<boolean> {
    try {
      const signer = await recoverTypedDataAddress({ domain: eip712Domain(this.chainId, this.address), types: BANN_EIP712_TYPES, primaryType: "Bann", message: bann, signature: sig });
      return getAddress(signer) === this.owner;
    } catch {
      return false;
    }
  }

  /** Show the vault a signed bann, which starts its wait under a withdrawal delay. Anyone may call it. */
  async announceBann(bann: OnchainBann, sig: Hex, now: number): Promise<Hex | null> {
    if (!(await this.ownerSigned(bann, sig))) throw new VaultError("BadSignature");
    const d = this.digest(bann);
    if ((this.announcedAt.get(d) ?? 0) > this.lockedSince) return null;
    this.announcedAt.set(d, now);
    return this.emit({ name: "BannAnnounced", id: bann.id, usableFrom: now + this.withdrawDelay, at: now });
  }

  // ------------------------------------------------------------ order gate

  isVenue(venue: Address, now: number): boolean {
    const from = this.venueSince.get(getAddress(venue)) ?? 0;
    return from !== 0 && now >= from;
  }

  private quiet(r: Rules, now: number): boolean {
    if (r.quietStart === r.quietEnd) return false;
    const m = Math.floor((now % DAY) / 60);
    return r.quietStart < r.quietEnd ? m >= r.quietStart && m < r.quietEnd : m >= r.quietStart || m < r.quietEnd;
  }

  /** True when `n` is at least as strict as `o` on every rule. */
  private tighter(n: Rules, o: Rules): boolean {
    const quietKept = o.quietStart === o.quietEnd || (n.quietStart === o.quietStart && n.quietEnd === o.quietEnd);
    return n.cooldown >= o.cooldown && quietKept && capKept(n.maxLeverage, o.maxLeverage) && capKept(n.maxMargin, o.maxMargin) && capKept(n.dailyLoss, o.dailyLoss) && capKept(n.maxSlippageBps, o.maxSlippageBps);
  }

  /** The stricter of two rule sets, field by field, as the contract's `_stricter`. */
  private stricter(n: Rules, o: Rules): Rules {
    const cap = <T extends bigint | number>(a: T, b: T): T =>
      BigInt(b) === 0n ? a : BigInt(a) === 0n ? b : BigInt(a) < BigInt(b) ? a : b;
    const quietKept = o.quietStart === o.quietEnd || (n.quietStart === o.quietStart && n.quietEnd === o.quietEnd);
    return {
      cooldown: Math.max(n.cooldown, o.cooldown),
      quietStart: quietKept ? n.quietStart : o.quietStart,
      quietEnd: quietKept ? n.quietEnd : o.quietEnd,
      maxLeverage: cap(n.maxLeverage, o.maxLeverage),
      maxMargin: cap(n.maxMargin, o.maxMargin),
      dailyLoss: cap(n.dailyLoss, o.dailyLoss),
      maxSlippageBps: cap(n.maxSlippageBps, o.maxSlippageBps),
    };
  }

  /** Hand over to a new owner. Everything the old key queued is dropped. */
  setOwner(caller: Address, owner: Address, now: number): Hex {
    this.onlyOwner(caller);
    if (BigInt(owner) === 0n) throw new VaultError("ZeroAddress");
    this.owner = getAddress(owner);
    this.pendingPolicy = this.pendingRules = this.pendingAgent = this.pendingWithdrawDelay = this.pendingWithdrawal = null;
    return this.emit({ name: "OwnerSet", owner: this.owner, at: now });
  }

  setRules(caller: Address, r: Rules, now: number): Hex {
    this.onlyOwner(caller);
    if (r.quietStart >= 1440 || r.quietEnd >= 1440 || r.maxSlippageBps > 10_000) throw new VaultError("BadRules");
    const tighter = this.tighter(r, this.rules);
    this.rules = this.stricter(r, this.rules);
    const set = this.emit({ name: "RulesSet", rules: { ...this.rules }, at: now });
    if (tighter) {
      this.pendingRules = null;
      return set;
    }
    const at = now + this.loosenDelay();
    this.pendingRules = { rules: { ...r }, at };
    return this.emit({ name: "RulesQueued", rules: { ...r }, effectiveAt: at, at: now });
  }

  applyRules(now: number): Hex {
    const p = this.pendingRules;
    if (!p) throw new VaultError("NoPendingRules");
    if (now < p.at) throw new VaultError("RulesLocked");
    this.rules = p.rules;
    this.pendingRules = null;
    return this.emit({ name: "RulesSet", rules: { ...p.rules }, at: now });
  }

  cancelRules(caller: Address, now: number): Hex {
    this.onlyOwner(caller);
    if (!this.pendingRules) throw new VaultError("NoPendingRules");
    this.pendingRules = null;
    return this.emit({ name: "RulesCancelled", at: now });
  }

  /** Under a withdrawal delay a new venue becomes usable only after that delay. */
  setVenue(caller: Address, venue: Address, allowed: boolean, now: number): Hex {
    this.onlyOwner(caller);
    const v = getAddress(venue);
    if (!allowed) this.venueSince.delete(v);
    else if (!this.venueSince.has(v)) this.venueSince.set(v, now + this.withdrawDelay);
    return this.emit({ name: "VenueSet", venue: v, allowed, usableFrom: this.venueSince.get(v) ?? 0, at: now });
  }

  /** Like a venue, a new market becomes usable only after the withdrawal delay. */
  setMarket(caller: Address, venue: Address, market: Hex, allowed: boolean, now: number): Hex {
    this.onlyOwner(caller);
    const key = `${getAddress(venue)}:${market.toLowerCase()}`;
    if (!allowed) this.marketSince.delete(key);
    else if (!this.marketSince.has(key)) this.marketSince.set(key, now + this.withdrawDelay);
    return this.emit({ name: "MarketSet", venue: getAddress(venue), market, allowed, usableFrom: this.marketSince.get(key) ?? 0, at: now });
  }

  isMarket(venue: Address, market: Hex, now: number): boolean {
    const from = this.marketSince.get(`${getAddress(venue)}:${market.toLowerCase()}`) ?? 0;
    return from !== 0 && now >= from;
  }

  /** `pulled` is what the venue took of the margin; a well-behaved venue takes all of it. */
  openOrder(caller: Address, o: OrderRequest, now: number, pulled: bigint = o.margin): Hex {
    this.onlyAgent(caller);
    if (this.paused) throw new VaultError("Paused");
    if (!this.isVenue(o.venue, now)) throw new VaultError("VenueNotAllowed");
    if (!this.isMarket(o.venue, o.market, now)) throw new VaultError("MarketNotAllowed");
    if (this.orders.has(o.id.toLowerCase())) throw new VaultError("OrderExists");
    this.rollDay(now);
    const r = this.rules;
    if (now < this.cooldownUntil) throw new VaultError("CooldownActive");
    if (this.quiet(r, now)) throw new VaultError("QuietHours");
    if (o.leverage === 0 || (r.maxLeverage !== 0 && o.leverage > r.maxLeverage)) throw new VaultError("OverLeverage");
    if (r.maxMargin !== 0n && this.openMargin + o.margin > r.maxMargin) throw new VaultError("OverMargin");
    if (this.openCount >= MAX_OPEN_ORDERS) throw new VaultError("TooManyOrders");
    if (r.dailyLoss !== 0n && this.lossToday >= r.dailyLoss) throw new VaultError("OverDailyLoss");
    if (o.margin > this.balance) throw new VaultError("InsufficientBalance");
    this.balance -= pulled;
    this.orders.set(o.id.toLowerCase(), { venue: getAddress(o.venue), margin: pulled, open: true });
    this.openMargin += pulled;
    this.openCount += 1;
    return this.emit({ name: "OrderOpened", id: o.id, venue: getAddress(o.venue), market: o.market, margin: pulled, leverage: o.leverage, at: now });
  }

  /** `returned` is what the venue sends back. The vault works out the loss from it. */
  closeOrder(caller: Address, id: Hex, returned: bigint, now: number): Hex {
    return this.closeOrderAtLeast(caller, id, returned, 0n, now);
  }

  /** As `closeOrder`, refusing if less than `minReturned` comes back. */
  closeOrderAtLeast(caller: Address, id: Hex, returned: bigint, minReturned: bigint, now: number): Hex {
    const o = this.orders.get(id.toLowerCase());
    if (!o?.open) throw new VaultError("OrderNotOpen");
    const by = this.sender(caller);
    if (by !== this.agent && by !== this.owner && by !== o.venue) throw new VaultError("NotAgent");
    if (returned < minReturned) throw new VaultError("ReturnedTooLittle");
    this.release(o);
    this.balance += returned;
    return this.settle(id, o.margin, returned, now);
  }

  /** Give up on an order the venue cannot close: the whole margin counts as lost. */
  writeOff(caller: Address, id: Hex, now: number): Hex {
    this.onlyOwner(caller);
    const o = this.orders.get(id.toLowerCase());
    if (!o?.open) throw new VaultError("OrderNotOpen");
    this.release(o);
    return this.settle(id, o.margin, 0n, now);
  }

  private release(o: { margin: bigint; open: boolean }) {
    o.open = false;
    this.openMargin -= o.margin;
    this.openCount -= 1;
  }

  private settle(id: Hex, margin: bigint, returned: bigint, now: number): Hex {
    const loss = returned < margin ? margin - returned : 0n;
    if (loss !== 0n) {
      this.rollDay(now);
      this.lossToday += loss;
      if (this.rules.cooldown !== 0) this.cooldownUntil = now + this.rules.cooldown;
    }
    return this.emit({ name: "OrderClosed", id, returned, loss, at: now });
  }

  // ------------------------------------------------------------ withdrawal delay

  setWithdrawDelay(caller: Address, delay: number, now: number): Hex {
    this.onlyOwner(caller);
    if (delay > MAX_WITHDRAW_DELAY) throw new VaultError("BadDelay");
    if (delay >= this.withdrawDelay) {
      if (delay > this.withdrawDelay) {
        this.lockedSince = now;
        this.pendingWithdrawal = null;
      }
      this.withdrawDelay = delay;
      this.pendingWithdrawDelay = null;
      return this.emit({ name: "WithdrawDelaySet", delay, at: now });
    }
    const at = now + this.loosenDelay();
    this.pendingWithdrawDelay = { delay, at };
    return this.emit({ name: "WithdrawDelayQueued", delay, effectiveAt: at, at: now });
  }

  applyWithdrawDelay(now: number): Hex {
    const p = this.pendingWithdrawDelay;
    if (!p) throw new VaultError("NoPendingDelay");
    if (now < p.at) throw new VaultError("DelayLocked");
    this.withdrawDelay = p.delay;
    this.pendingWithdrawDelay = null;
    return this.emit({ name: "WithdrawDelaySet", delay: p.delay, at: now });
  }

  requestWithdraw(caller: Address, to: Address, amount: bigint, now: number): Hex {
    this.onlyOwner(caller);
    this.pendingWithdrawal = { to: getAddress(to), amount, readyAt: now + this.withdrawDelay };
    return this.emit({ name: "WithdrawRequested", to: getAddress(to), amount, readyAt: now + this.withdrawDelay, at: now });
  }

  cancelWithdraw(caller: Address, now: number): Hex {
    this.onlyOwner(caller);
    if (!this.pendingWithdrawal) throw new VaultError("WithdrawNotRequested");
    this.pendingWithdrawal = null;
    return this.emit({ name: "WithdrawCancelled", at: now });
  }

  withdraw(caller: Address, to: Address, amount: bigint, now: number): Hex {
    this.onlyOwner(caller);
    if (this.withdrawDelay !== 0) {
      const w = this.pendingWithdrawal;
      if (!w || w.to !== getAddress(to) || w.amount !== amount) throw new VaultError("WithdrawNotRequested");
      if (now < w.readyAt) throw new VaultError("WithdrawLocked");
      this.pendingWithdrawal = null;
    }
    if (amount > this.balance) throw new VaultError("InsufficientBalance");
    this.balance -= amount;
    return this.emit({ name: "Withdrawn", to: getAddress(to), amount, at: now });
  }

  /** Switching the agent off is instant; under a withdrawal delay a new key waits for it. */
  setAgent(caller: Address, agent: Address, now = 0): Hex {
    this.onlyOwner(caller);
    const a = getAddress(agent);
    if (a === ZERO || this.withdrawDelay === 0) {
      this.agent = a;
      this.pendingAgent = null;
      return this.emit({ name: "AgentSet", agent: a, at: now });
    }
    this.pendingAgent = { agent: a, at: now + this.withdrawDelay };
    return this.emit({ name: "AgentQueued", agent: a, effectiveAt: now + this.withdrawDelay, at: now });
  }

  applyAgent(now: number): Hex {
    const p = this.pendingAgent;
    if (!p) throw new VaultError("NoPendingAgent");
    if (now < p.at) throw new VaultError("AgentLocked");
    this.agent = p.agent;
    this.pendingAgent = null;
    return this.emit({ name: "AgentSet", agent: p.agent, at: now });
  }

  cancelAgent(caller: Address, now: number): Hex {
    this.onlyOwner(caller);
    if (!this.pendingAgent) throw new VaultError("NoPendingAgent");
    this.pendingAgent = null;
    return this.emit({ name: "AgentCancelled", at: now });
  }

  // ------------------------------------------------------------ attempt

  /**
   * Run one of the agent's calls; if the vault refuses it, record the refusal instead of failing.
   * Returns true when the call went through. Only the agent may call it.
   */
  async attempt(caller: Address, call: (as: Address) => unknown, now: number): Promise<boolean> {
    if (getAddress(caller) !== this.agent) throw new VaultError("NotAgent");
    this.acting = this.agent;
    try {
      await call(this.agent);
      return true;
    } catch (err) {
      if (!(err instanceof VaultError)) throw err;
      this.refusals += 1;
      this.emit({ name: "Refused", reason: err.code, at: now });
      return false;
    } finally {
      this.acting = null;
    }
  }

  anchorAudit(caller: Address, root: Hex, seq: bigint, now: number): Hex {
    if (getAddress(caller) !== this.agent && getAddress(caller) !== this.owner) throw new VaultError("NotAgent");
    return this.emit({ name: "AuditAnchored", root, seq, at: now });
  }
}
