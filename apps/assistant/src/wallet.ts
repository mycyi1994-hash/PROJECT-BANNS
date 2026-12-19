import { useSyncExternalStore } from "react";
import { chain } from "./chain";
import { t } from "./i18n";

/* ------------------------------------------------------------------ *
 * The visitor's own vault on the testnet, once they have made one.    *
 *                                                                     *
 * `agentKey` is the AI's hot key for that vault. In the product it    *
 * lives with the assistant's server; here it is made in the browser   *
 * and kept in localStorage, so the attack lab can use it the way a    *
 * thief would. It can do nothing the vault does not allow, which is   *
 * the point. Testnet only.                                            *
 * ------------------------------------------------------------------ */

export type Hex = `0x${string}`;
export type SignedBann = { id: Hex; payee: Hex; maxAmount: string; validAfter: number; validUntil: number; intentHash: Hex; sig: Hex };
export type MyVault = { owner: Hex; vault: Hex; agent: Hex; agentKey: Hex; factory: Hex; bann?: SignedBann;
  /** The block the vault was made in, where its history starts. */
  block?: number };

const KEY = "banns.myvault.v1";
const TX_KEY = "banns.mytx.v1";
const listeners = new Set<() => void>();
let cached: MyVault | null | undefined;

function read(): MyVault | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as MyVault | null;
    // A vault from another deployment of the factory is no use here.
    return v && chain?.factory && v.factory === chain.factory ? v : null;
  } catch {
    return null;
  }
}

export function myVault(): MyVault | null {
  if (cached === undefined) cached = read();
  return cached;
}

export function saveMyVault(v: MyVault | null) {
  cached = v;
  try {
    if (v) localStorage.setItem(KEY, JSON.stringify(v));
    else localStorage.removeItem(KEY);
  } catch {
    /* in memory only */
  }
  listeners.forEach((f) => f());
}

export function useMyVault() {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    myVault,
    () => null,
  );
}

/** Transactions this browser sent to the visitor's vault, so their hashes can link to the explorer. */
export function myTxs(): string[] {
  try {
    return JSON.parse(localStorage.getItem(TX_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

export function rememberTx(hash: string) {
  try {
    localStorage.setItem(TX_KEY, JSON.stringify([hash, ...myTxs()].slice(0, 60)));
  } catch {
    /* in memory only */
  }
}

/** A short line for a wallet call that did not go through. */
export function walletMessage(e: unknown) {
  const code = (e as { code?: string })?.code;
  if (code !== "rejected" && code !== "no-wallet" && typeof navigator !== "undefined" && navigator.onLine === false) return t("인터넷 연결을 확인해주세요", "Check your connection");
  return code === "no-wallet"
    ? t("지갑이 있는 브라우저에서 열어주세요", "Open this in a browser with a wallet")
    : code === "no-gas"
      ? t("테스트넷 BNB가 필요해요", "You need testnet BNB")
      : code === "wrong-account"
        ? t("금고를 만든 계정으로 바꿔주세요", "Switch to the account that made the vault")
        : code === "rejected"
          ? t("취소했어요", "Cancelled")
          : t("연결이 안 됐어요. 잠시 뒤 다시 해주세요", "That did not go through. Try again shortly");
}
