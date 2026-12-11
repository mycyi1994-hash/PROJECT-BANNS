/**
 * Wires up a complete demo session: user device, agent, vault, friends' agents, world.
 * Used by the web app, the tests and the CLI.
 */
import { FriendAgent, DEFAULT_DISCLOSURE } from "./a2a.js";
import { BannsAgent } from "./agent.js";
import type { Approval, Bann } from "./bann.js";
import { generateKeyBundle } from "./crypto.js";
import { UserDevice } from "./device.js";
import { EncryptedMemory } from "./memory.js";
import { DEFAULT_SETTINGS, type PolicySettings } from "./policy.js";
import { toUnits } from "./util.js";
import { VaultModel } from "./vault.js";
import { DEMO_POLICY_DEFAULTS, type World, createWorld, demoAddress } from "./world.js";
import type { PublicIdentity } from "./crypto.js";

/** BNB Smart Chain testnet. */
export const DEMO_CHAIN_ID = 97;

export interface Session {
  world: World;
  device: UserDevice;
  agent: BannsAgent;
  vault: VaultModel;
  memory: EncryptedMemory;
  friends: Map<string, FriendAgent>;
}

export interface SessionOptions {
  userName?: string;
  settings?: Partial<PolicySettings>;
  approve: (bann: Bann, device: UserDevice) => Promise<Approval>;
  /** Simulated delay for friends approving on their phones. */
  friendApprovalDelayMs?: number;
  now?: () => number;
}

export async function createSession(opts: SessionOptions): Promise<Session> {
  const world = createWorld(opts.userName);
  const device = new UserDevice(generateKeyBundle(opts.userName ?? "You"));
  const agentKeys = generateKeyBundle("Banns agent");
  const memory = await EncryptedMemory.create();
  const now = opts.now ?? (() => Math.floor(Date.now() / 1000));

  const vault = new VaultModel({
    chainId: DEMO_CHAIN_ID,
    address: demoAddress("vault"),
    owner: device.identity.evmAddress,
    agent: agentKeys.identity.evmAddress,
    token: "USDT",
    perTxLimit: DEMO_POLICY_DEFAULTS.autoPayLimit,
    dailyLimit: DEMO_POLICY_DEFAULTS.dailyLimit,
  });
  const t = now();
  vault.deposit("you (top-up)", DEMO_POLICY_DEFAULTS.startingBalance, t);
  for (const m of world.merchants.filter((m) => m.autonomous)) vault.setMerchant(device.identity.evmAddress, m.address, true, t);

  const known = new Map<string, PublicIdentity>([[agentKeys.identity.id, agentKeys.identity]]);
  const delay = opts.friendApprovalDelayMs ?? 1200;
  const minji = new FriendAgent(
    "Minji",
    generateKeyBundle("Minji's agent"),
    [
      { day: "Fri", start: "09:00", end: "18:00", title: "Work (Cyberport)" },
      { day: "Fri", start: "18:00", end: "19:00", title: "Pilates — Wan Chai" },
    ],
    { disclosure: DEFAULT_DISCLOSURE, autoSplitLimit: toUnits(20), approvalDelayMs: delay },
    known,
  );
  const jay = new FriendAgent(
    "Jay",
    generateKeyBundle("Jay's agent"),
    [
      { day: "Fri", start: "14:00", end: "17:00", title: "Investor call" },
      { day: "Fri", start: "17:00", end: "19:15", title: "Flight KE607 lands HKG 18:40" },
    ],
    { disclosure: DEFAULT_DISCLOSURE, autoSplitLimit: toUnits(10), approvalDelayMs: delay },
    known,
  );
  const friends = new Map<string, FriendAgent>([
    ["minji", minji],
    ["jay", jay],
  ]);

  const agent = new BannsAgent({
    world,
    vault,
    memory,
    agentKeys,
    user: device.identity,
    friends,
    settings: { ...DEFAULT_SETTINGS, bannTtlSec: DEMO_POLICY_DEFAULTS.bannTtlSec, ...opts.settings },
    approve: (bann) => opts.approve(bann, device),
    now,
  });

  return { world, device, agent, vault, memory, friends };
}
