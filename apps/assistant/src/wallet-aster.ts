import { useSyncExternalStore } from "react";
import { Aster, COINS, MAX_LEVERAGE, type Account, type Coin, type Order } from "@banns/agent/aster";
import type { Act, Outcome } from "@banns/agent/act";
import type { ClosedTrade } from "@banns/agent/habits";
import { pause, type Pause } from "@banns/agent/pause";
import { getLang } from "./i18n";

/* ------------------------------------------------------------------ *
 * The Banns wallet, on Aster's testnet: play money on a real exchange. *
 * Both keys are made on this device and stay on it. The server never   *
 * sees them. Good enough for play money only: before real money the    *
 * wallet has to live somewhere that survives a lost phone.             *
 * ------------------------------------------------------------------ */
const KEY = "banns.wallet.testnet.v1", WORDS = "banns.wallet.words.v1", RESTS = "banns.wallet.rests.v1", GUARD = "banns.wallet.guard.v1";
export const REST = 10 * 60_000;
type Saved = { wallet: `0x${string}`; agent: `0x${string}`; address: string; ready?: boolean };
/** What someone said when they went in, kept beside the trade it belongs to. */
export type Word = { coin: Coin; at: number; text: string; leverage: number; against?: boolean };
/** An order Banns has stepped in front of. It waits for the user's choice. */
export type Held = { order: Order; words: string; pause: Pause; talked?: boolean };
/** An order that was let go for a short break. */
export type Rest = { coin: Coin; side: "long" | "short"; words: string; at: number; until: number };
export type Wallet = {
  address?: string;
  /** Money has arrived at least once. */
  funded: boolean;
  account?: Account;
  trades?: ClosedTrade[];
  words: Word[];
  held?: Held;
  rests: Rest[];
  /** An order handed to the trade page to be looked at and changed. */
  draft?: { order: Order; words: string };
  /** Banns may step in front of a rushed order. */
  guard: boolean;
  busy?: "wallet" | "money" | "open" | "close";
  stale: boolean;
};
const load = <T,>(key: string): T | undefined => { try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined; } catch { return undefined; } };
const store = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* this visit only */ } };

let saved = load<Saved>(KEY);
let state: Wallet = { address: saved?.address, funded: !!saved?.ready, words: load<Word[]>(WORDS) ?? [], rests: load<Rest[]>(RESTS) ?? [], guard: load<boolean>(GUARD) ?? true, stale: false };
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
    const usd = await d.claim().catch(async (e) => {
      // Asked for earlier and shown only now.
      const there = (e as Error).message === "wait" && !saved!.ready ? (await d.account().catch(() => undefined))?.equity : 0;
      if (there) return there;
      throw e;
    });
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

/** Looks at an order the way Banns does. True when Banns has stepped in front of it. */
export const setDraft = (draft?: { order: Order; words: string }) => set({ draft });
let laid: { coin: Coin; side: "long" | "short" } | undefined;
/** Told to Banns with the next message only: the order card the app has just shown. */
export const layOut = (order?: Order) => { laid = order && { coin: order.coin, side: order.side }; };
export const setGuard = (on: boolean) => { store(GUARD, on); set({ guard: on }); };
export async function check(order: Order, words: string) {
  if (!state.guard) return false;
  // Reading the trades must not hold up an order for long: without them only the words are weighed.
  if (!state.trades) await Promise.race([readTrades().catch(() => undefined), new Promise((r) => setTimeout(r, 1500))]);
  const why = pause({ notional: order.usd * order.leverage, words }, state.trades ?? [], Date.now());
  if (why) set({ held: { order, words, pause: why } });
  return !!why;
}
export const talkedOver = () => state.held && set({ held: { ...state.held, talked: true } });
export function letGo() {
  const h = state.held;
  if (!h) return;
  const at = Date.now(), rests = [...state.rests, { coin: h.order.coin, side: h.order.side, words: h.words, at, until: at + REST }].slice(-100);
  store(RESTS, rests);
  set({ held: undefined, rests });
}
export function wake() {
  const now = Date.now(), rests = state.rests.map((r) => (r.until > now ? { ...r, until: now } : r));
  store(RESTS, rests);
  set({ rests });
}
export const dropHeld = () => set({ held: undefined });

/** What Banns is told when they talk: read from the exchange by this device, without any key. */
export function described() {
  if (!state.funded || !state.account) return undefined;
  const h = state.held, now = Date.now();
  return {
    holdings: state.account.holdings.map(({ coin, side, size, entry, mark, leverage, pnl, stop }) => ({ coin, side, size, entry, mark, leverage, pnl, stop })),
    trades: (state.trades ?? []).slice(0, 40).map((x) => ({ ...x, words: wordFor(state.words, x.symbol.replace("USDT", ""), x.openedAt)?.text || undefined })),
    ...(h ? { held: { coin: h.order.coin, side: h.order.side, why: spokenPause(h.pause), words: h.words.trim() || undefined } } : {}),
    resting: state.rests.some((r) => r.until > now),
    ...(laid ? { laid } : {}),
  };
}
/** The words Banns steps in with. */
export function spokenPause(p: Pause) {
  const lang = getLang();
  return ((lang === "ko" ? "잠깐만요. " : "Hold on. ") + p.title[lang] + (p.line ? " " + p.line[lang] + "." : "")).replace(/\s+/g, " ").slice(0, 190);
}

export async function enter(order: Order, words: string, against = false) {
  if (state.busy) return;
  set({ busy: "open" });
  try {
    const done = await (await open()).open(order);
    const all = [...state.words, { coin: order.coin, at: done.at, text: words.trim().slice(0, 120), leverage: order.leverage, ...(against ? { against } : {}) }].slice(-300);
    store(WORDS, all);
    set({ words: all, held: undefined });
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
/** What the rules need to know to read a sentence: the coin they hold, the leverage they last used. */
export const ground = () => ({ coins: COINS, maxLeverage: MAX_LEVERAGE, coin: state.account?.holdings[0]?.coin, leverage: state.words.at(-1)?.leverage });
/** May a sentence act here: only on a wallet with money in it. */
export const canAct = () => state.funded && !!state.account;
/** Does what the user's own sentence asked for and says what came of it. Never throws. */
export async function perform(act: Extract<Act, { do: "send" | "close" | "rest" | "drop" }>): Promise<Outcome> {
  try {
    if (act.do === "rest") { if (state.held) letGo(); return { did: "rested" }; }
    if (act.do === "drop") { dropHeld(); return { did: "dropped" }; }
    if (state.busy) return { did: "failed", problem: "busy" };
    await refresh().catch(() => undefined);
    const holdings = state.account?.holdings ?? [];
    if (act.do === "close") {
      const coin = act.coin ?? (holdings.length === 1 ? holdings[0].coin : undefined);
      if (!coin || !holdings.some((h) => h.coin === coin)) return { did: "failed", problem: "none" };
      await leave(coin as Coin);
      const last = state.trades?.find((x) => x.symbol === coin + "USDT" && Date.now() - x.closedAt < 60_000);
      return { did: "closed", coin, ...(last ? { pnl: last.pnl } : {}) };
    }
    // Banns has already stepped in front of this one, and they said to send it anyway.
    const over = act.anyway ? state.held : undefined;
    const order = over?.order ?? (act.order as Order), words = over?.words ?? act.words;
    if (holdings.some((h) => h.coin === order.coin)) return { did: "failed", problem: "open" };
    const free = state.account?.free;
    if (free !== undefined && order.usd > free * 0.99) return { did: "failed", problem: "funds" };
    if (!over && await check(order, words)) return { did: "held", why: spokenPause(state.held!.pause) };
    const done = await enter(order, words, !!over);
    if (!done) return { did: "failed", problem: "busy" };
    return { did: "sent", coin: order.coin, side: order.side, price: done.price, stop: order.stop };
  } catch (e) {
    void refresh().catch(() => undefined);
    const { code, message } = e as { code?: number; message?: string };
    return { did: "failed", ...(message === "small" ? { problem: "small" as const } : message === "side" || message === "far" ? { problem: "stop" as const }
      : code === -2019 ? { problem: "funds" as const } : message === "held" ? { problem: "open" as const } : {}) };
  }
}
/** The nearest one within a few seconds of the fill. */
export const wordFor = (words: Word[], coin: string, openedAt: number) => {
  const gap = (w: Word) => Math.abs(w.at - openedAt);
  return words.filter((w) => w.coin === coin && gap(w) < 5000).sort((a, b) => gap(a) - gap(b))[0];
};
