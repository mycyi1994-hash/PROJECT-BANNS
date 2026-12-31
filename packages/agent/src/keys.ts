import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "viem";
import { HDKey, privateKeyToAccount } from "viem/accounts";

/** BNB Smart Chain testnet. The only chain an agent key from this module may ever sign for. */
export const TESTNET_CHAIN_ID = 97;
export const TESTNET_NETWORK = "bsc-testnet";

/**
 * One master seed on the server, one agent key per user.
 *
 * - The seed is never used directly: it is first bound to the testnet with a keyed hash, so the
 *   same seed reused for another chain or another app derives unrelated keys.
 * - Every derivation names the chain it signs for and refuses anything but BSC testnet.
 * - A leaked agent key exposes one user's vault, and only within that vault's rules.
 *   A leaked seed exposes every user's vault on testnet, still only within their rules.
 */
export class AgentKeys {
  private root: HDKey;
  constructor(seedHex: string, network: string | undefined) {
    if (network !== TESTNET_NETWORK) throw Error("Agent seed is testnet-only: set BANNS_AGENT_NETWORK=bsc-testnet");
    if (!/^0x[0-9a-fA-F]{64}$/.test(seedHex)) throw Error("Agent seed must be 32 bytes of hex (0x + 64 hex)");
    const bound = hmac(
      sha256,
      new TextEncoder().encode("banns/agent/" + TESTNET_NETWORK + "/" + TESTNET_CHAIN_ID),
      hexToBytes(seedHex as `0x${string}`),
    );
    this.root = HDKey.fromMasterSeed(bound);
  }
  /** The private key for user `index` (1, 2, 3 …), only for chain 97. */
  key(index: number, chainId: number): `0x${string}` {
    if (chainId !== TESTNET_CHAIN_ID) throw Error("Agent keys sign only on BSC testnet (chain 97)");
    if (!Number.isInteger(index) || index < 1 || index >= 2 ** 31) throw Error("Invalid user index");
    // Hardened to the last step: a leaked child key plus the parent xpub cannot walk back to siblings.
    const child = this.root.derive(`m/44'/60'/0'/0/${index}'`);
    if (!child.privateKey) throw Error("Derivation failed");
    return bytesToHex(child.privateKey);
  }
  account(index: number, chainId: number) {
    return privateKeyToAccount(this.key(index, chainId));
  }
  /** The public address only: safe to show the user so they can set it as their vault's agent. */
  address(index: number) {
    return this.account(index, TESTNET_CHAIN_ID).address;
  }
}

/** Throws unless an RPC endpoint really is BSC testnet. Call before signing anything. */
export async function assertTestnet(rpc: string, fetcher: typeof fetch = fetch) {
  if ((await chainIdOf(rpc, fetcher)) !== TESTNET_CHAIN_ID)
    throw Error("RPC is not BSC testnet (chain 97): refusing to start");
}

/** A local Hardhat chain for the attack experiments. */
export const LOCAL_CHAIN_ID = 31337;
export async function chainIdOf(rpc: string, fetcher: typeof fetch = fetch) {
  const res = await fetcher(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
  });
  const { result } = (await res.json()) as { result?: string };
  return typeof result === "string" ? Number.parseInt(result, 16) : NaN;
}
