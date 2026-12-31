import raw from "./deployment.json";
import { myTxs } from "./wallet";

/* ------------------------------------------------------------------ *
 * The vault on a public chain, when there is one.                     *
 *                                                                     *
 * deployment.json is written by packages/contracts/scripts/prove.cjs, *
 * which deploys BannsVault and sends every attack in the attack lab   *
 * as a real transaction. Until that has run the file is empty, and    *
 * nothing in the app links to a block explorer.                       *
 * ------------------------------------------------------------------ */

type Proof = { hash: string; error: string | null };
type Deployment = {
  network: string;
  chainId: number;
  explorer: string;
  vault: string;
  steps: Record<string, Proof>;
  /** Present once scripts/factory.cjs has run: visitors can then make their own vault. */
  factory?: string;
  venue?: string;
  people?: { cafe: string; jimin: string; attacker: string };
};

const d = raw as Partial<Deployment>;
export const chain: Deployment | null = d.vault && d.explorer && d.steps ? (d as Deployment) : null;

/** The transaction that proves a step of the attack lab, by its key in prove.cjs. */
export const proof = (key?: string): Proof | undefined => (key ? chain?.steps[key] : undefined);

/** A link to the block explorer, for hashes that are really on the chain. */
export function txUrl(hash?: string) {
  if (!chain || !hash) return undefined;
  return Object.values(chain.steps).some((p) => p.hash === hash) || myTxs().includes(hash) ? `${chain.explorer}/tx/${hash}` : undefined;
}
