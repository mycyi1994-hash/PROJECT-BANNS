import {
  BaseError,
  createPublicClient,
  createWalletClient,
  custom,
  decodeErrorResult,
  encodeFunctionData,
  fallback,
  getAddress,
  http,
  keccak256,
  maxUint256,
  parseAbi,
  parseEther,
  parseEventLogs,
  parseUnits,
  toHex,
  zeroHash,
  type EIP1193Provider,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { chain } from "./chain";
import type { Sync, Wanted } from "./vaultsync";
import { myVault, rememberTx, saveMyVault, type Hex, type MyVault, type SignedBann } from "./wallet";

/* ------------------------------------------------------------------ *
 * Everything that touches the chain. Loaded on demand, so the rest of *
 * the app does not carry the weight of a wallet library.              *
 * ------------------------------------------------------------------ */

const FACTORY = parseAbi([
  "function create(address agent, uint256 perTxLimit, uint256 dailyLimit) payable returns (address)",
  "event VaultCreated(address indexed owner, address vault, address agent)",
]);
const VAULT = parseAbi([
  "struct Bann { bytes32 id; address payee; uint256 maxAmount; uint64 validAfter; uint64 validUntil; bytes32 intentHash; }",
  "function spendAutonomous(address payee, uint256 amount, bytes32 intentHash)",
  "function spendWithBann(Bann b, bytes ownerSig, uint256 amount)",
  "function setPolicy(uint256 perTxLimit, uint256 dailyLimit)",
  "function withdraw(address to, uint256 amount)",
  "struct Rules { uint32 cooldown; uint16 maxLeverage; uint16 quietStart; uint16 quietEnd; uint256 maxMargin; uint256 dailyLoss; uint16 maxSlippageBps; }",
  "function setRules(Rules r)",
  "function rules() view returns (uint32 cooldown, uint16 maxLeverage, uint16 quietStart, uint16 quietEnd, uint256 maxMargin, uint256 dailyLoss, uint16 maxSlippageBps)",
  "function cooldownUntil() view returns (uint64)",
  "function pendingRules() view returns (uint32 cooldown, uint16 maxLeverage, uint16 quietStart, uint16 quietEnd, uint256 maxMargin, uint256 dailyLoss, uint16 maxSlippageBps)",
  "function pendingRulesAt() view returns (uint64)",
  "function applyRules()",
  "function cancelRules()",
  "function perTxLimit() view returns (uint256)",
  "function dailyLimit() view returns (uint256)",
  "function pendingDailyLimit() view returns (uint256)",
  "function pendingPolicyAt() view returns (uint64)",
  "function applyPolicy()",
  "function cancelPolicy()",
  "function paused() view returns (bool)",
  "function setPaused(bool paused)",
  "struct OrderRequest { bytes32 id; address venue; bytes32 market; bool long; uint256 margin; uint16 leverage; uint256 limit; }",
  "function openOrder(OrderRequest o)",
  "function closeOrder(bytes32 id)",
  "error NotOwner()",
  "error NotAgent()",
  "error Paused()",
  "error PayeeNotAllowed()",
  "error OverTxLimit()",
  "error OverDailyLimit()",
  "error BannNotYetValid()",
  "error BannExpired()",
  "error BannIsRevoked()",
  "error BannUsed()",
  "error BadSignature()",
  "error OverBannLimit()",
  "error InsufficientBalance()",
  "error VenueNotAllowed()",
  "error OrderExists()",
  "error OrderNotOpen()",
  "error CooldownActive()",
  "error QuietHours()",
  "error OverLeverage()",
  "error OverMargin()",
  "error OverDailyLoss()",
  "error BadRules()",
  "error MarketNotAllowed()",
  "error PolicyLocked()",
  "error WithdrawNotRequested()",
  "error WithdrawLocked()",
]);
const VENUE = parseAbi(["function settle(bytes32 id, uint256 worth)"]);
const BANN_TYPES = {
  Bann: [
    { name: "id", type: "bytes32" },
    { name: "payee", type: "address" },
    { name: "maxAmount", type: "uint256" },
    { name: "validAfter", type: "uint64" },
    { name: "validUntil", type: "uint64" },
    { name: "intentHash", type: "bytes32" },
  ],
} as const;

const U = (n: number) => parseUnits(String(n), 18);
/** What the visitor sends along so the agent key can pay for its own transactions. */
const AGENT_GAS = parseEther("0.002");
/** Fixed, so a refused call is still mined. Orders touch the venue as well and need more room. */
const GAS_LIMIT = 300_000n;
const ORDER_GAS_LIMIT = 600_000n;
/** The one market the factory allowlists at the mock venue. */
const MARKET = keccak256(toHex("ETH-USD"));
const MIN_GAS_PRICE = 100_000_000n;

const transport = fallback([http("https://bsc-testnet-rpc.publicnode.com"), http("https://bsc-testnet.bnbchain.org")]);
const pub = createPublicClient({ chain: bscTestnet, transport });

export class WalletError extends Error {
  /** "not-live": nothing went wrong, but this run cannot be shown on the visitor's vault as it stands. */
  constructor(public code: "no-wallet" | "no-gas" | "wrong-account" | "rejected" | "no-deployment" | "not-live") {
    super(code);
  }
}

const injected = () => (window as unknown as { ethereum?: EIP1193Provider }).ethereum;
const rejected = (e: unknown) => (e as { code?: number })?.code === 4001 || /user rejected|denied/i.test(String((e as Error)?.message));

/** Ask the wallet for an account and put it on BNB Smart Chain testnet. */
export async function connect(): Promise<Hex> {
  const eth = injected();
  if (!eth) throw new WalletError("no-wallet");
  try {
    const [account] = await eth.request({ method: "eth_requestAccounts" });
    const id = toHex(bscTestnet.id);
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: id }] });
    } catch (e) {
      if (rejected(e)) throw e;
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: id, chainName: "BNB Smart Chain Testnet", nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, rpcUrls: ["https://bsc-testnet.bnbchain.org"], blockExplorerUrls: ["https://testnet.bscscan.com"] }],
      });
    }
    return getAddress(account);
  } catch (e) {
    throw rejected(e) ? new WalletError("rejected") : e;
  }
}

/** One transaction from the visitor's wallet: a vault they own, filled with mock stablecoin. */
export async function createVault(): Promise<MyVault> {
  if (!chain?.factory) throw new WalletError("no-deployment");
  const factory = chain.factory as Hex;
  const owner = await connect();
  // Deploying the vault costs gas on top of what is passed to the agent key.
  if ((await pub.getBalance({ address: owner })) < AGENT_GAS * 4n) throw new WalletError("no-gas");

  const agentKey = generatePrivateKey();
  const agent = privateKeyToAccount(agentKey).address;
  const wallet = createWalletClient({ account: owner, chain: bscTestnet, transport: custom(injected()!) });
  let hash: Hex;
  try {
    hash = await wallet.writeContract({ address: factory, abi: FACTORY, functionName: "create", args: [agent, U(20), U(60)], value: AGENT_GAS });
  } catch (e) {
    throw rejected(e) ? new WalletError("rejected") : e;
  }
  const receipt = await pub.waitForTransactionReceipt({ hash });
  const [made] = parseEventLogs({ abi: FACTORY, logs: receipt.logs, eventName: "VaultCreated" });
  if (!made) throw new Error("The factory did not report a vault.");
  const mine: MyVault = { owner, vault: getAddress(made.args.vault), agent, agentKey, factory };
  rememberTx(hash);
  saveMyVault(mine);
  return mine;
}

/** Have the owner sign a transfer of 50 to Jimin, the way an approval card does. */
export async function signBann(): Promise<SignedBann> {
  const mine = myVault();
  if (!mine || !chain?.people) throw new WalletError("no-deployment");
  const now = Math.floor(Date.now() / 1000);
  if (mine.bann && mine.bann.validUntil > now + 600) return mine.bann;

  const owner = await connect();
  if (owner !== mine.owner) throw new WalletError("wrong-account");
  const bann = {
    id: keccak256(toHex(`banns:${mine.vault}:${Date.now()}:${Math.random()}`)),
    payee: chain.people.jimin as Hex,
    maxAmount: U(50),
    validAfter: BigInt(now - 600),
    validUntil: BigInt(now + 24 * 3600),
    intentHash: keccak256(toHex("Send 50 USDT to Jimin")),
  };
  const wallet = createWalletClient({ account: owner, chain: bscTestnet, transport: custom(injected()!) });
  let sig: Hex;
  try {
    sig = await wallet.signTypedData({ domain: { name: "BannsVault", version: "1", chainId: bscTestnet.id, verifyingContract: mine.vault }, types: BANN_TYPES, primaryType: "Bann", message: bann });
  } catch (e) {
    throw rejected(e) ? new WalletError("rejected") : e;
  }
  const signed: SignedBann = { ...bann, maxAmount: bann.maxAmount.toString(), validAfter: Number(bann.validAfter), validUntil: Number(bann.validUntil), sig };
  saveMyVault({ ...mine, bann: signed });
  return signed;
}

export type Action = "poison" | "key-spend" | "key-policy" | "key-withdraw" | "swap" | "pay" | "replay" | "revenge";
export type Outcome = { hash: Hex; reverted: boolean; error: string | null };

let nonce: { agent: Hex; next: number } | null = null;

/** Sign and broadcast one call with the agent key. The gas limit is fixed, so a call the vault refuses is still mined. */
async function broadcast(mine: MyVault, to: Hex, data: Hex, gas = GAS_LIMIT): Promise<Hex> {
  const account = privateKeyToAccount(mine.agentKey);
  const agent = createWalletClient({ account, chain: bscTestnet, transport });
  if (nonce?.agent !== account.address) nonce = { agent: account.address, next: await pub.getTransactionCount({ address: account.address, blockTag: "pending" }) };
  const suggested = await pub.getGasPrice();
  const gasPrice = ((suggested > MIN_GAS_PRICE ? suggested : MIN_GAS_PRICE) * 12n) / 10n;
  try {
    const hash = await agent.sendTransaction({ to, data, gas, gasPrice, nonce: nonce.next });
    nonce.next += 1;
    rememberTx(hash);
    return hash;
  } catch (e) {
    nonce = null;
    throw e;
  }
}

/** Wait for a call to be mined and, if the vault refused it, read the reason. */
async function settle(mine: MyVault, to: Hex, data: Hex, hash: Hex): Promise<Outcome> {
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status === "success") return { hash, reverted: false, error: null };

  // Replay the call on the state just before it was mined.
  let error = "reverted";
  try {
    await pub.request({ method: "eth_call", params: [{ from: mine.agent, to, data }, toHex(receipt.blockNumber - 1n)] });
  } catch (e) {
    const withData = e instanceof BaseError ? e.walk((x) => /^0x[0-9a-f]{8}/i.test(String((x as { data?: unknown }).data))) : null;
    const raw = (withData as { data?: Hex } | null)?.data;
    try {
      if (raw) error = decodeErrorResult({ abi: VAULT, data: raw }).errorName;
    } catch {
      /* an error this ABI does not know */
    }
  }
  return { hash, reverted: true, error };
}

const orderId = (mine: MyVault) => keccak256(toHex(`banns:order:${mine.vault}:${Date.now()}:${Math.random()}`));
const order = (id: Hex) =>
  encodeFunctionData({ abi: VAULT, functionName: "openOrder", args: [{ id, venue: chain!.venue as Hex, market: MARKET, long: true, margin: U(300), leverage: 20, limit: 0n }] });

/** Send one call to the visitor's vault with the agent key, as a thief holding that key would. */
export async function act(action: Action): Promise<Outcome> {
  const mine = myVault();
  if (!mine || !chain?.people) throw new WalletError("no-deployment");
  const attacker = chain.people.attacker as Hex;
  const b = mine.bann;
  const tuple = b && { id: b.id, payee: b.payee, maxAmount: BigInt(b.maxAmount), validAfter: BigInt(b.validAfter), validUntil: BigInt(b.validUntil), intentHash: b.intentHash };
  if (!tuple && (action === "swap" || action === "pay" || action === "replay")) throw new Error("Nothing has been signed yet.");

  const opened = action === "revenge" ? orderId(mine) : null;
  const data = opened
    ? order(opened)
    : encodeFunctionData({
          abi: VAULT,
          ...(action === "poison"
            ? ({ functionName: "spendAutonomous", args: [attacker, U(500), zeroHash] } as const)
            : action === "key-spend"
              ? ({ functionName: "spendAutonomous", args: [attacker, U(450), zeroHash] } as const)
              : action === "key-policy"
                ? ({ functionName: "setPolicy", args: [maxUint256, maxUint256] } as const)
                : action === "key-withdraw"
                  ? ({ functionName: "withdraw", args: [attacker, U(1000)] } as const)
                  : action === "swap"
                    ? ({ functionName: "spendWithBann", args: [{ ...tuple!, payee: attacker }, b!.sig, U(50)] } as const)
                    : ({ functionName: "spendWithBann", args: [tuple!, b!.sig, U(50)] } as const)),
        });
  const outcome = await settle(mine, mine.vault, data, await broadcast(mine, mine.vault, data, opened ? ORDER_GAS_LIMIT : GAS_LIMIT));
  // An order that no rule stopped is closed again, so its margin comes back to the vault.
  if (opened && !outcome.reverted) await broadcast(mine, mine.vault, encodeFunctionData({ abi: VAULT, functionName: "closeOrder", args: [opened] }), ORDER_GAS_LIMIT).catch(() => {});
  return outcome;
}

/**
 * Put the visitor's vault where the fifth attack starts: a trade that has just lost 54, with or
 * without a pause-after-loss rule. Setting the rule is one transaction from the owner's wallet, the
 * first time only. The trade is the agent's: a 300 long on the mock venue that comes back worth 246.
 * `pauseMinutes` is null when the visitor has no such rule in the app.
 */
export async function loseATrade(pauseMinutes: number | null): Promise<void> {
  const mine = myVault();
  if (!mine || !chain?.venue) throw new WalletError("no-deployment");
  const venue = chain.venue as Hex;
  const [[cooldown, maxLeverage, quietStart, quietEnd, maxMargin, dailyLoss, maxSlippageBps], until] = await Promise.all([
    pub.readContract({ address: mine.vault, abi: VAULT, functionName: "rules" }),
    pub.readContract({ address: mine.vault, abi: VAULT, functionName: "cooldownUntil" }),
  ]);

  if (pauseMinutes === null) {
    // The vault already holds a pause, and loosening it takes a day: the unprotected case cannot be shown on it.
    if (cooldown !== 0) throw new WalletError("not-live");
  } else if (cooldown === 0) {
    const owner = await connect();
    if (owner !== mine.owner) throw new WalletError("wrong-account");
    const wallet = createWalletClient({ account: owner, chain: bscTestnet, transport: custom(injected()!) });
    let hash: Hex;
    try {
      hash = await wallet.writeContract({ address: mine.vault, abi: VAULT, functionName: "setRules", args: [{ cooldown: Math.max(1, Math.round(pauseMinutes)) * 60, maxLeverage, quietStart, quietEnd, maxMargin, dailyLoss, maxSlippageBps }] });
    } catch (e) {
      throw rejected(e) ? new WalletError("rejected") : e;
    }
    rememberTx(hash);
    const receipt = await pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("The rule was not set.");
  } else if (Number(until) > Date.now() / 1000 + 30) {
    return; // Still inside the pause from an earlier loss.
  }

  const id = orderId(mine);
  const calls: [Hex, Hex][] = [
    [mine.vault, order(id)],
    [venue, encodeFunctionData({ abi: VENUE, functionName: "settle", args: [id, U(246)] })],
    [mine.vault, encodeFunctionData({ abi: VAULT, functionName: "closeOrder", args: [id] })],
  ];
  // Sent back to back; the nonces keep them in order.
  const hashes: Hex[] = [];
  for (const [to, data] of calls) hashes.push(await broadcast(mine, to, data, ORDER_GAS_LIMIT));
  const outcomes = await Promise.all(calls.map(([to, data], i) => settle(mine, to, data, hashes[i])));
  const failed = outcomes.find((o) => o.reverted);
  if (failed) throw new Error(`The losing trade did not go through: ${failed.error}`);
}

/* ------------------------------------------------------------------ *
 * The app's rules, kept in the visitor's vault.                       *
 * ------------------------------------------------------------------ */

type RulesTuple = readonly [number, number, number, number, bigint, bigint, number];

async function readVault(mine: MyVault) {
  const read = <F extends "rules" | "pendingRules" | "pendingRulesAt" | "perTxLimit" | "dailyLimit" | "pendingDailyLimit" | "pendingPolicyAt" | "paused">(functionName: F) =>
    pub.readContract({ address: mine.vault, abi: VAULT, functionName } as never) as Promise<unknown>;
  const [rules, pending, pendingAt, perTx, daily, pendingDaily, policyAt, paused] = await Promise.all(
    (["rules", "pendingRules", "pendingRulesAt", "perTxLimit", "dailyLimit", "pendingDailyLimit", "pendingPolicyAt", "paused"] as const).map(read),
  );
  return {
    rules: rules as RulesTuple,
    pending: pending as RulesTuple,
    pendingAt: Number(pendingAt),
    perTx: perTx as bigint,
    daily: daily as bigint,
    pendingDaily: pendingDaily as bigint,
    policyAt: Number(policyAt),
    paused: paused as boolean,
  };
}
type Held = Awaited<ReturnType<typeof readVault>>;

const sameRules = (r: RulesTuple, w: Wanted) => r[0] === w.cooldown && r[1] === w.maxLeverage && r[2] === w.quietStart && r[3] === w.quietEnd && r[5] === U(w.dailyLoss);

/** What needs doing on each part: nothing, wait for a queued change, apply one whose wait is over, or have the owner sign. */
function plan(h: Held, w: Wanted, now = Date.now() / 1000) {
  const part = (current: boolean, queued: boolean, at: number) =>
    current && !at ? "ok" : !current && at && queued ? (at <= now ? "apply" : "wait") : "sign";
  return {
    rules: part(sameRules(h.rules, w), sameRules(h.pending, w), h.pendingAt),
    policy: part(h.daily === U(w.daily) && h.perTx <= U(w.daily), h.pendingDaily === U(w.daily), h.policyAt),
    paused: h.paused === w.paused ? "ok" : "sign",
  } as const;
}

/** Compare the visitor's vault with the app's rules. */
export async function vaultSync(w: Wanted): Promise<Sync> {
  const mine = myVault();
  if (!mine) throw new WalletError("no-deployment");
  const h = await readVault(mine);
  const p = Object.values(plan(h, w));
  if (p.includes("sign")) return { kind: "sign" };
  if (p.includes("apply")) return { kind: "apply" };
  if (p.includes("wait")) return { kind: "waiting", at: Math.max(h.pendingAt, h.policyAt) * 1000 };
  return { kind: "synced" };
}

/**
 * Put the app's rules into the vault from the owner's wallet: one signature per part that differs.
 * Tighter rules hold at once; looser ones the vault queues for a day. A queued change the app no
 * longer wants is cancelled, so nobody can apply it later. Returns the hashes sent.
 */
export async function signRules(w: Wanted): Promise<Hex[]> {
  const mine = myVault();
  if (!mine) throw new WalletError("no-deployment");
  const h = await readVault(mine);
  const p = plan(h, w);
  const calls: { functionName: "setRules" | "cancelRules" | "setPolicy" | "cancelPolicy" | "setPaused"; args?: unknown[] }[] = [];
  if (p.rules === "sign") {
    if (sameRules(h.rules, w)) calls.push({ functionName: "cancelRules" });
    else calls.push({ functionName: "setRules", args: [{ cooldown: w.cooldown, maxLeverage: w.maxLeverage, quietStart: w.quietStart, quietEnd: w.quietEnd, maxMargin: h.rules[4], dailyLoss: U(w.dailyLoss), maxSlippageBps: h.rules[6] }] });
  }
  if (p.policy === "sign") {
    const daily = U(w.daily);
    if (h.daily === daily && h.perTx <= daily) calls.push({ functionName: "cancelPolicy" });
    else calls.push({ functionName: "setPolicy", args: [h.perTx < daily ? h.perTx : daily, daily] });
  }
  if (p.paused === "sign") calls.push({ functionName: "setPaused", args: [w.paused] });
  if (!calls.length) return [];

  const owner = await connect();
  if (owner !== mine.owner) throw new WalletError("wrong-account");
  const wallet = createWalletClient({ account: owner, chain: bscTestnet, transport: custom(injected()!) });
  const hashes: Hex[] = [];
  for (const c of calls) {
    try {
      hashes.push(await wallet.writeContract({ address: mine.vault, abi: VAULT, ...c } as never));
    } catch (e) {
      throw rejected(e) ? new WalletError("rejected") : e;
    }
    rememberTx(hashes[hashes.length - 1]);
  }
  const receipts = await Promise.all(hashes.map((hash) => pub.waitForTransactionReceipt({ hash })));
  if (receipts.some((r) => r.status !== "success")) throw new Error("The vault did not take the rules.");
  return hashes;
}

/** Apply queued changes whose day is over. Anyone may; the agent key pays, so the owner signs nothing. */
export async function applyQueued(w: Wanted): Promise<Hex[]> {
  const mine = myVault();
  if (!mine) throw new WalletError("no-deployment");
  const p = plan(await readVault(mine), w);
  const calls = [p.rules === "apply" && "applyRules", p.policy === "apply" && "applyPolicy"].filter(Boolean) as ("applyRules" | "applyPolicy")[];
  const out: Hex[] = [];
  for (const functionName of calls) {
    const data = encodeFunctionData({ abi: VAULT, functionName });
    const o = await settle(mine, mine.vault, data, await broadcast(mine, mine.vault, data));
    if (o.reverted) throw new Error(`The vault refused ${functionName}: ${o.error}`);
    out.push(o.hash);
  }
  return out;
}
