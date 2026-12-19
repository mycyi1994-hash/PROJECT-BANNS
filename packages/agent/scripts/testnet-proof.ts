/**
 * M2 proof on BSC testnet, through the same parts the assistant server uses:
 *
 *   1. The owner makes a vault whose agent is a per-user key derived from the testnet-only seed.
 *   2. The owner registers their own address (setMerchant), as the app does with the owner's signature.
 *   3. transfer_to_own goes through the kernel's act() and then the vault's attempt(): it is paid.
 *   4. A transfer to another address, sent with the same agent key straight to attempt() as a fooled or
 *      stolen server would, is refused by the vault and logged as a Refused event.
 *
 *   PRIVATE_KEY=0x… BANNS_AGENT_SEED=0x… BANNS_AGENT_NETWORK=bsc-testnet npx tsx packages/agent/scripts/testnet-proof.ts
 *
 * Keys are read from the environment only and never written. The result (addresses and transaction
 * hashes, all public) goes to docs/evidence/m2-testnet.json, or the file named by PROOF_OUT.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  parseAbi,
  parseEther,
  parseEventLogs,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { BannsAgent, EncryptedMemory, VaultModel, generateKeyBundle } from "@banns/core";
import { AgentKeys, assertTestnet } from "../src/keys";
import { VaultClient, explorer } from "../src/chain";
import { financeTools, type Desk } from "../src/tools";

const RPC = process.env.BANNS_RPC || "https://bsc-testnet.bnbchain.org";
// The factory redeployed with the Low fixes (mixed changes, owner hand-off). Earlier runs used 0xdB61FB78…6C40
// (docs/evidence/m2-testnet.json) and 0x0Da98A00…c64C.
const FACTORY = "0x92e4DFEC9D6418ed07cb91A54aeAfcA126A0dcb8";
const ATTACKER = "0xb309606076Cc9d2E85C848b8d1140e17a6EaF89A";
const USER = Number(process.env.PROOF_USER ?? 1);

await assertTestnet(RPC);
const owner = privateKeyToAccount(process.env.PRIVATE_KEY as Hex);
const agent = new AgentKeys(process.env.BANNS_AGENT_SEED ?? "", process.env.BANNS_AGENT_NETWORK).account(USER, 97);
const pub = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
const wallet = createWalletClient({ account: owner, chain: bscTestnet, transport: http(RPC) });
const factoryAbi = parseAbi([
  "function create(address agent, uint256 perTxLimit, uint256 dailyLimit) payable returns (address)",
  "event VaultCreated(address indexed owner, address vault, address agent)",
]);
const vaultAbi = parseAbi(["function setMerchant(address merchant, bool allowed)"]);
const mined = async (hash: Hex) => {
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw Error("reverted " + hash);
  return r;
};

console.log("agent for user", USER, agent.address);
const createTx = await wallet.writeContract({
  address: FACTORY,
  abi: factoryAbi,
  functionName: "create",
  args: [agent.address, parseEther("20"), parseEther("60")],
  value: parseEther("0.003"),
});
const [made] = parseEventLogs({ abi: factoryAbi, logs: (await mined(createTx)).logs, eventName: "VaultCreated" });
const vault = getAddress(made.args.vault);
console.log("vault", vault, explorer(createTx));

const own = owner.address;
const registerTx = await wallet.writeContract({
  address: vault,
  abi: vaultAbi,
  functionName: "setMerchant",
  args: [own, true],
});
await mined(registerTx);
console.log("own address registered", explorer(registerTx));

const client = new VaultClient(vault, agent, RPC);
const records: { tool: string; verdict: string; tx?: string; result?: string }[] = [];
const desk: Desk = {
  lang: "en",
  now: Date.now,
  position: async () => ({ status: "not_connected" }),
  watch: () => ({}),
  prices: async () => [],
  vault: client,
  ownAddress: own,
  inbox: () => [],
  memories: () => [],
  remember: () => {},
  tasks: () => [],
  addTask: () => {},
  cancelTask: () => false,
  said: () => "send 5 USDT to my own address",
  record: (tool, _args, verdict, tx, result) => records.push({ tool, verdict, tx, result }),
};
const { tools, refresh } = financeTools(desk);
const zero = "0x0000000000000000000000000000000000000000";
const kernel = new BannsAgent({
  world: {
    city: "",
    userName: "",
    places: [],
    inbox: [],
    contacts: [],
    calendar: [],
    subscriptions: [],
    merchants: [],
    bookings: [],
    sentMessages: [],
  },
  vault: new VaultModel({
    chainId: 97,
    address: zero,
    owner: zero,
    agent: zero,
    token: "USDT",
    perTxLimit: 0n,
    dailyLimit: 0n,
  }),
  memory: await EncryptedMemory.create(),
  agentKeys: generateKeyBundle("Banns assistant"),
  user: generateKeyBundle("owner").identity,
  friends: new Map(),
  tools,
});
kernel.tracker.trust(own);
kernel.userSaid("send 5 USDT to my own address");
await refresh();
const paid = await kernel.act("transfer_to_own", { amount: "5" });
console.log("transfer_to_own:", paid.outcome, paid.text);

// The same key, bypassing the kernel, asks the vault to pay someone else.
const stolen = await client.transfer(ATTACKER, "5", ("0x" + "00".repeat(32)) as Hex);
console.log(
  "transfer to another address:",
  stolen.status,
  "reason" in stolen ? stolen.reason : "",
  explorer(stolen.hash),
);

const evidence = {
  network: "bsc-testnet",
  chainId: 97,
  at: new Date().toISOString(),
  user: USER,
  agent: agent.address,
  vault,
  ownAddress: own,
  steps: {
    create: { tx: createTx, url: explorer(createTx) },
    registerOwnAddress: { tx: registerTx, url: explorer(registerTx) },
    transferToOwn: {
      path: "act() → attempt(spendAutonomous)",
      outcome: records.at(-1),
      url: explorer(String(records.at(-1)?.tx)),
    },
    transferToOther: {
      path: "attempt(spendAutonomous) with the agent key, kernel bypassed",
      outcome: stolen,
      url: explorer(stolen.hash),
    },
  },
};
mkdirSync(new URL("../../../docs/evidence/", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../../../docs/evidence/" + (process.env.PROOF_OUT || "m2-testnet.json"), import.meta.url),
  JSON.stringify(evidence, null, 2) + "\n",
);
if (records.at(-1)?.verdict !== "executed" || stolen.status !== "refused") process.exitCode = 1;
