import { createHash } from "node:crypto";
import { createPublicClient, http, isAddress, getAddress, verifyMessage, type Hex } from "viem";
import { bscTestnet } from "viem/chains";
import { assertTestnet } from "@banns/agent/keys";

/**
 * Sign-up proves two things with one wallet signature:
 * the person holds the key that owns the vault, and they hold an unused invite.
 * The server never sees or stores any owner key.
 */
export const JOIN_WINDOW_MS = 10 * 60000;
export const inviteTag = (code: string) => createHash("sha256").update(code).digest("hex").slice(0, 16);
export function joinMessage(vault: string, invite: string, issued: string, site: string) {
  return [
    "Banns: link this vault to my assistant",
    "Site: " + site,
    "Vault: " + vault,
    "Invite: " + inviteTag(invite),
    "Issued: " + issued,
  ].join("\n");
}
/** Signing in again later (new device, expired session): the same wallet, no invite. */
export function loginMessage(vault: string, issued: string, site: string) {
  return ["Banns: sign in to my assistant", "Site: " + site, "Vault: " + vault, "Issued: " + issued].join("\n");
}
export type JoinInput = {
  invite: string;
  owner: string;
  vault: string;
  issued: string;
  signature: string;
  site: string;
};
export type LoginInput = Omit<JoinInput, "invite">;
export type VaultOwner = (vault: `0x${string}`) => Promise<string>;

/**
 * `sites` are the hosts this server answers on. The signed text names one of them, so a signature
 * collected by another site for its own "link this vault" prompt is useless here.
 */
export async function verifyJoin(x: JoinInput, vaultOwner: VaultOwner, now: number, sites: string[]) {
  if (!x || typeof x.invite !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(x.invite)) throw Error("join");
  return signed(x, vaultOwner, now, sites, (vault) => joinMessage(vault, x.invite, x.issued, x.site));
}
export async function verifyLogin(x: LoginInput, vaultOwner: VaultOwner, now: number, sites: string[]) {
  return signed(x, vaultOwner, now, sites, (vault) => loginMessage(vault, x.issued, x.site));
}
async function signed(
  x: LoginInput,
  vaultOwner: VaultOwner,
  now: number,
  sites: string[],
  text: (vault: string) => string,
) {
  if (
    !x ||
    typeof x.owner !== "string" ||
    !isAddress(x.owner) ||
    typeof x.vault !== "string" ||
    !isAddress(x.vault) ||
    typeof x.issued !== "string" ||
    typeof x.site !== "string" ||
    !sites.includes(x.site) ||
    typeof x.signature !== "string" ||
    !/^0x[0-9a-fA-F]+$/.test(x.signature)
  )
    throw Error("join");
  const issued = Date.parse(x.issued);
  if (!Number.isFinite(issued) || Math.abs(now - issued) > JOIN_WINDOW_MS) throw Error("join");
  const owner = getAddress(x.owner),
    vault = getAddress(x.vault);
  if (!(await verifyMessage({ address: owner, message: text(vault), signature: x.signature as Hex })))
    throw Error("signature");
  // The vault itself must name this wallet as its owner: no one can link a vault they do not control.
  if (getAddress(await vaultOwner(vault)) !== owner) throw Error("owner");
  return { owner, vault };
}

/** Reads `owner()` from the vault on BSC testnet. */
/**
 * Reads a vault's owner from BSC testnet only. The RPC's chain id is checked before the first read
 * (and again after a failure), so a mainnet or other-chain RPC can never decide who owns a vault.
 */
export function chainOwner(rpc = "https://bsc-testnet.bnbchain.org", fetcher: typeof fetch = fetch): VaultOwner {
  const client = createPublicClient({ chain: bscTestnet, transport: http(rpc, { fetchFn: fetcher }) });
  const abi = [
    { type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  ] as const;
  let checked: Promise<void> | undefined;
  return async (vault) => {
    checked ??= assertTestnet(rpc, fetcher).catch((e) => {
      checked = undefined;
      throw e;
    });
    await checked;
    return client.readContract({ address: vault, abi, functionName: "owner" });
  };
}
