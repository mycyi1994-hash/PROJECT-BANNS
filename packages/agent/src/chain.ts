import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  formatUnits,
  getAddress,
  http,
  parseAbi,
  parseEventLogs,
  parseUnits,
  toFunctionSelector,
  type Address,
  type Hex,
  type LocalAccount,
  type PublicClient,
  type WalletClient,
} from "viem";
import { bscTestnet, hardhat } from "viem/chains";
import { LOCAL_CHAIN_ID, TESTNET_CHAIN_ID, assertTestnet, chainIdOf } from "./keys";

/** The parts of BannsVault the assistant server uses. Shared by the app and the server. */
export const VAULT_ABI = parseAbi([
  "function owner() view returns (address)",
  "function agent() view returns (address)",
  "function token() view returns (address)",
  "function isMerchant(address) view returns (bool)",
  "function perTxLimit() view returns (uint256)",
  "function dailyLimit() view returns (uint256)",
  "function spentToday() view returns (uint256)",
  "function dayIndex() view returns (uint256)",
  "function paused() view returns (bool)",
  "function spendAutonomous(address payee, uint256 amount, bytes32 intentHash)",
  "struct OrderRequest { bytes32 id; address venue; bytes32 market; bool long; uint256 margin; uint16 leverage; uint256 limit; }",
  "function openOrder(OrderRequest o)",
  "function attempt(bytes call) returns (bool ok)",
  "function pendingRulesAt() view returns (uint64)",
  "function pendingPolicyAt() view returns (uint64)",
  "function applyRules()",
  "function applyPolicy()",
  "event Refused(address indexed caller, bytes4 indexed selector, bytes4 indexed reason, bytes32 callHash)",
  "event AutonomousSpend(address indexed payee, uint256 amount, bytes32 intentHash)",
  "event OrderOpened(bytes32 indexed id, address indexed venue, bytes32 indexed market, bool long, uint256 margin, uint16 leverage)",
  "error NotOwner()",
  "error NotAgent()",
  "error Paused()",
  "error PayeeNotAllowed()",
  "error OverTxLimit()",
  "error OverDailyLimit()",
  "error InsufficientBalance()",
  "error VenueNotAllowed()",
  "error OrderExists()",
  "error CooldownActive()",
  "error QuietHours()",
  "error OverLeverage()",
  "error OverMargin()",
  "error OverDailyLoss()",
  "error MarketNotAllowed()",
  "error SlippageRuleOff()",
  "error TooManyOrders()",
  "error ReturnedTooLittle(uint256 got, uint256 min)",
]);
const ERC20 = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
]);

/** Error names by selector, for the reason inside a Refused event. */
export const REASONS = new Map(
  VAULT_ABI.filter((x) => x.type === "error").map(
    (x) => [toFunctionSelector(`${x.name}(${x.inputs.map((i) => i.type).join(",")})`), x.name] as const,
  ),
);

/** What happened to one call the agent asked the vault to make. */
export type Outcome =
  | { status: "done"; hash: Hex }
  | { status: "refused"; hash: Hex; reason: string }
  | { status: "reverted"; hash: Hex };

export type VaultState = {
  vault: Address;
  token: Address;
  balance: string;
  perTxLimit: string;
  dailyLimit: string;
  spentToday: string;
  paused: boolean;
};

/** Fixed, so a call the vault refuses is still mined and its Refused event is on the chain. */
const GAS = 300_000n;
const ORDER_GAS = 600_000n;
const MIN_GAS_PRICE = 100_000_000n;

/**
 * One user's vault, driven by that user's own agent key on BSC testnet only
 * (or, for the attack experiments, a local Hardhat chain: no real money anywhere).
 * Every money call is wrapped in `attempt`, so a rule the call breaks is recorded on the chain as a
 * Refused event instead of a revert. Calls from one key go out one at a time (one nonce line per key).
 */
export class VaultClient {
  readonly vault: Address;
  private pub: PublicClient;
  private wallet: WalletClient;
  private line: Promise<unknown> = Promise.resolve();
  private checked?: Promise<void>;
  private decimals?: number;

  constructor(
    vault: string,
    private account: LocalAccount,
    private rpc = "https://bsc-testnet.bnbchain.org",
    private fetcher: typeof fetch = fetch,
    private network: "testnet" | "local" = "testnet",
  ) {
    this.vault = getAddress(vault);
    const transport = http(rpc, { fetchFn: fetcher });
    this.pub = createPublicClient({ chain: this.chain, transport }) as PublicClient;
    this.wallet = createWalletClient({ account, chain: this.chain, transport });
  }

  private get chain() {
    return this.network === "local" ? hardhat : bscTestnet;
  }

  private testnet() {
    const check =
      this.network === "local"
        ? async () => {
            if ((await chainIdOf(this.rpc, this.fetcher)) !== LOCAL_CHAIN_ID) throw Error("RPC is not a local chain");
          }
        : () => assertTestnet(this.rpc, this.fetcher);
    this.checked ??= check().catch((e) => {
      this.checked = undefined;
      throw e;
    });
    return this.checked;
  }

  private read<T>(
    functionName: string,
    args: unknown[] = [],
    address: Address = this.vault,
    abi = VAULT_ABI,
  ): Promise<T> {
    return this.pub.readContract({ address, abi, functionName, args } as never) as Promise<T>;
  }

  async units(): Promise<number> {
    this.decimals ??= Number(
      await this.read<number>("decimals", [], await this.read<Address>("token"), ERC20 as never),
    );
    return this.decimals;
  }

  async state(): Promise<VaultState> {
    await this.testnet();
    const token = await this.read<Address>("token");
    const d = await this.units();
    const [balance, perTx, daily, spentRaw, day, paused, block] = await Promise.all([
      this.read<bigint>("balanceOf", [this.vault], token, ERC20 as never),
      this.read<bigint>("perTxLimit"),
      this.read<bigint>("dailyLimit"),
      this.read<bigint>("spentToday"),
      this.read<bigint>("dayIndex"),
      this.read<boolean>("paused"),
      this.pub.getBlock(),
    ]);
    // The vault resets the day lazily on the next spend; read it the way the vault will.
    const spent = block.timestamp / 86400n === day ? spentRaw : 0n;
    return {
      vault: this.vault,
      token,
      balance: formatUnits(balance, d),
      perTxLimit: formatUnits(perTx, d),
      dailyLimit: formatUnits(daily, d),
      spentToday: formatUnits(spent, d),
      paused,
    };
  }

  async isOwnAddress(a: string): Promise<boolean> {
    await this.testnet();
    return this.read<boolean>("isMerchant", [getAddress(a)]);
  }

  /** Is this key the vault's agent? A vault that names another agent will refuse every call. */
  async isAgent(): Promise<boolean> {
    await this.testnet();
    return getAddress(await this.read<Address>("agent")) === this.account.address;
  }

  /** Ask the vault to pay `amount` (in token units, e.g. "5" USDT) to a payee. */
  async transfer(payee: string, amount: string, intent: Hex): Promise<Outcome> {
    const value = parseUnits(amount, await this.units());
    return this.attempt(
      encodeFunctionData({ abi: VAULT_ABI, functionName: "spendAutonomous", args: [getAddress(payee), value, intent] }),
    );
  }

  /** Ask the vault to buy on a venue the owner listed: one times, buy to open. */
  async spot(o: { id: Hex; venue: string; market: Hex; amount: string; limit?: bigint }): Promise<Outcome> {
    const margin = parseUnits(o.amount, await this.units());
    const call = encodeFunctionData({
      abi: VAULT_ABI,
      functionName: "openOrder",
      args: [
        {
          id: o.id,
          venue: getAddress(o.venue),
          market: o.market,
          long: true,
          margin,
          leverage: 1,
          limit: o.limit ?? 0n,
        },
      ],
    });
    return this.attempt(call, ORDER_GAS);
  }

  /** Send `attempt(call)` with the agent key, wait for it, and read the vault's answer from the receipt. */
  attempt(call: Hex, gas = GAS): Promise<Outcome> {
    return this.send(encodeFunctionData({ abi: VAULT_ABI, functionName: "attempt", args: [call] }), gas).then(
      ({ receipt, hash }) => settle(receipt, hash),
    );
  }

  /** Owner-signed loosening still waiting out its delay: ready times in ms, 0 when nothing is queued. */
  async queued(): Promise<{ rules: number; policy: number; now: number }> {
    await this.testnet();
    const [rules, policy, block] = await Promise.all([
      this.read<bigint>("pendingRulesAt"),
      this.read<bigint>("pendingPolicyAt"),
      this.pub.getBlock(),
    ]);
    return { rules: Number(rules) * 1000, policy: Number(policy) * 1000, now: Number(block.timestamp) * 1000 };
  }

  /**
   * Put the owner's queued change into force once its delay has passed. The vault lets anyone call
   * `applyRules`/`applyPolicy`; it only applies what the owner signed, and only after the wait.
   */
  async apply(which: "rules" | "policy"): Promise<{ status: "done" | "reverted"; hash: Hex }> {
    const data = encodeFunctionData({ abi: VAULT_ABI, functionName: which === "rules" ? "applyRules" : "applyPolicy" });
    const { receipt, hash } = await this.send(data, GAS);
    return { status: receipt.status === "success" ? "done" : "reverted", hash };
  }

  private send(data: Hex, gas: bigint) {
    const run = this.line.then(async () => {
      await this.testnet();
      const suggested = await this.pub.getGasPrice();
      const gasPrice = ((suggested > MIN_GAS_PRICE ? suggested : MIN_GAS_PRICE) * 12n) / 10n;
      const hash = await this.wallet.sendTransaction({
        account: this.account,
        chain: this.chain,
        to: this.vault,
        data,
        gas,
        gasPrice,
      });
      return { receipt: await this.pub.waitForTransactionReceipt({ hash }), hash };
    });
    this.line = run.catch(() => undefined);
    return run;
  }
}

/** Read the vault's answer from a mined `attempt` receipt. */
export function settle(
  receipt: { status: "success" | "reverted"; logs: never[] | readonly unknown[] },
  hash: Hex,
): Outcome {
  if (receipt.status !== "success") return { status: "reverted", hash };
  const [no] = parseEventLogs({ abi: VAULT_ABI, logs: receipt.logs as never, eventName: "Refused" });
  return no
    ? { status: "refused", hash, reason: REASONS.get(no.args.reason) ?? no.args.reason }
    : { status: "done", hash };
}

export const CHAIN_ID = TESTNET_CHAIN_ID;
export const explorer = (hash: string) => "https://testnet.bscscan.com/tx/" + hash;
