import { useSyncExternalStore } from "react";
import { Aster, type Account, type Coin, type Order } from "@banns/agent/aster";
import type { ClosedTrade } from "@banns/agent/habits";

/* ------------------------------------------------------------------ *
 * The Banns wallet, on Aster's testnet: play money on a real exchange. *
 * Both keys are made on this device and stay on it. The server never   *
 * sees them. Good enough for play money only: before real money the    *
 * wallet has to live somewhere that survives a lost phone.             *
 * ------------------------------------------------------------------ */
const KEY = "banns.wallet.testnet.v1", WORDS = "banns.wallet.words.v1";
type Saved = { wallet: `0x${string}`; agent: `0x${string}`; address: string; ready?: boolean };
/** What someone said when they went in, kept beside the trade it belongs to. */
export type Word = { coin: Coin; at: number; text: string; leverage: number };
export type Wallet = {
  address?: string;
  /** Money has arrived at least once. */
  funded: boolean;
  account?: Account;
  trades?: ClosedTrade[];
  words: Word[];
  busy?: "wallet" | "money" | "open" | "close";
  stale: boolean;
};
const load = <T,>(key: string): T | undefined => { try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined; } catch { return undefined; } };
const store = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* this visit only */ } };

let saved = load<Saved>(KEY);
let state: Wallet = { address: saved?.address, funded: !!saved?.ready, words: load<Word[]>(WORDS) ?? [], stale: false };
const subs = new Set<() => void>();
const set = (change: Partial<Wallet>) => { state = { ...state, ...change }; subs.forEach((f) => f()); };
export const useWallet = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state, () => state);

let desk: Promise<Aster> | undefined;
/** Signing is loaded only by someone who uses it. */
function open(): Promise<Aster> {
  return (desk ??= import("viem/accounts").then((v) => {
    if (!saved) {
      const wallet = v.generatePrivateKey();
      saved = { wallet, agent: v.generatePrivateKey(), address: v.privateKeyToAccount(wallet).address };
      store(KEY, saved);
      set({ address: saved.address });
    }
    return new Aster({ wallet: v.privateKeyToAccount(saved.wallet), agent: v.privateKeyToAccount(saved.agent) });
  }).catch((e) => { desk = undefined; throw e; }));
}

let reading: Promise<void> | undefined;
export function refresh(): Promise<void> {
  if (!saved?.ready) return Promise.resolve();
  return (reading ??= open().then((d) => d.account()).then((account) => set({ account, stale: false }), () => set({ stale: true })).finally(() => { reading = undefined; }));
}
export async function readTrades() {
  if (!saved?.ready) return set({ trades: [] });
  set({ trades: await (await open()).trades() });
}

/** Makes the wallet if there is none, and fills it with play money. */
export async function fund() {
  if (state.busy) return;
  set({ busy: "wallet" });
  try {
    const d = await open();
    if (!saved!.ready) await d.register();
    set({ busy: "money" });
    const usd = await d.claim();
    saved = { ...saved!, ready: true };
    store(KEY, saved);
    // The faucet answers a moment before the money shows.
    for (let i = 0; i < 12; i++) {
      const account = await d.account().catch(() => undefined);
      if (account && account.equity > (state.account?.equity ?? 0)) { set({ account, funded: true, stale: false }); break; }
      await new Promise((r) => setTimeout(r, 900));
    }
    set({ funded: true });
    return usd;
  } finally { set({ busy: undefined }); }
}

export async function enter(order: Order, words: string) {
  if (state.busy) return;
  set({ busy: "open" });
  try {
    const done = await (await open()).open(order);
    const all = [...state.words, { coin: order.coin, at: done.at, text: words.trim().slice(0, 120), leverage: order.leverage }].slice(-300);
    store(WORDS, all);
    set({ words: all });
    await refresh();
    return done;
  } finally { set({ busy: undefined }); }
}
export async function leave(coin: Coin) {
  if (state.busy) return;
  set({ busy: "close" });
  try {
    await (await open()).close(coin);
    await refresh();
    await readTrades().catch(() => undefined);
  } finally { set({ busy: undefined }); }
}
/** The nearest one within a few seconds of the fill. */
export const wordFor = (words: Word[], coin: string, openedAt: number) => {
  const gap = (w: Word) => Math.abs(w.at - openedAt);
  return words.filter((w) => w.coin === coin && gap(w) < 5000).sort((a, b) => gap(a) - gap(b))[0];
};
