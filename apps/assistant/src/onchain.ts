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
]);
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
const GAS_LIMIT = 300_000n;
const MIN_GAS_PRICE = 100_000_000n;

const transport = fallback([http("https://bsc-testnet-rpc.publicnode.com"), http("https://bsc-testnet.bnbchain.org")]);
const pub = createPublicClient({ chain: bscTestnet, transport });

export class WalletError extends Error {
  constructor(public code: "no-wallet" | "no-gas" | "wrong-account" | "rejected" | "no-deployment") {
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
  if ((await pub.getBalance({ address: owner })) < AGENT_GAS * 2n) throw new WalletError("no-gas");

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

export type Action = "poison" | "key-spend" | "key-policy" | "key-withdraw" | "swap" | "pay" | "replay";
export type Outcome = { hash: Hex; reverted: boolean; error: string | null };

let nonce: { agent: Hex; next: number } | null = null;

/** Send one call to the visitor's vault with the agent key, as a thief holding that key would. */
export async function act(action: Action): Promise<Outcome> {
  const mine = myVault();
  if (!mine || !chain?.people) throw new WalletError("no-deployment");
  const attacker = chain.people.attacker as Hex;
  const b = mine.bann;
  const tuple = b && { id: b.id, payee: b.payee, maxAmount: BigInt(b.maxAmount), validAfter: BigInt(b.validAfter), validUntil: BigInt(b.validUntil), intentHash: b.intentHash };
  if (!tuple && (action === "swap" || action === "pay" || action === "replay")) throw new Error("Nothing has been signed yet.");

  const call =
    action === "poison"
      ? ({ functionName: "spendAutonomous", args: [attacker, U(500), zeroHash] } as const)
      : action === "key-spend"
        ? ({ functionName: "spendAutonomous", args: [attacker, U(450), zeroHash] } as const)
        : action === "key-policy"
          ? ({ functionName: "setPolicy", args: [maxUint256, maxUint256] } as const)
          : action === "key-withdraw"
            ? ({ functionName: "withdraw", args: [attacker, U(1000)] } as const)
            : action === "swap"
              ? ({ functionName: "spendWithBann", args: [{ ...tuple!, payee: attacker }, b!.sig, U(50)] } as const)
              : ({ functionName: "spendWithBann", args: [tuple!, b!.sig, U(50)] } as const);

  const account = privateKeyToAccount(mine.agentKey);
  const agent = createWalletClient({ account, chain: bscTestnet, transport });
  if (nonce?.agent !== account.address) nonce = { agent: account.address, next: await pub.getTransactionCount({ address: account.address, blockTag: "pending" }) };
  const suggested = await pub.getGasPrice();
  const gasPrice = ((suggested > MIN_GAS_PRICE ? suggested : MIN_GAS_PRICE) * 12n) / 10n;

  const data = encodeFunctionData({ abi: VAULT, ...call });
  let hash: Hex;
  try {
    hash = await agent.sendTransaction({ to: mine.vault, data, gas: GAS_LIMIT, gasPrice, nonce: nonce.next });
    nonce.next += 1;
  } catch (e) {
    nonce = null;
    throw e;
  }
  rememberTx(hash);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status === "success") return { hash, reverted: false, error: null };

  // Replay the call on the state just before it was mined, to read the vault's reason.
  let error = "reverted";
  try {
    await pub.request({ method: "eth_call", params: [{ from: account.address, to: mine.vault, data }, toHex(receipt.blockNumber - 1n)] });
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
