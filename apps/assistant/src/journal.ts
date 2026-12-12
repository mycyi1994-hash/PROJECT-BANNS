import { onScale, scaleOf } from "./prices";
import { useSyncExternalStore } from "react";
import type { Bi } from "./i18n";
import type { TokenId } from "./model";

/** Why a trade was taken. Only the first one was in the plan. */
export type Mood = "plan" | "fomo" | "revenge" | "impulse";

export type Trade = {
  id: string;
  symbol: TokenId;
  side: "long" | "short";
  leverage: number;
  entry: number;
  exit: number;
  size: number;
  openedAt: number;
  closedAt: number;
  mood: Mood;
  note?: string;
};

export const MOODS: Record<Mood, { label: Bi; tone: "up" | "warn" | "down" }> = {
  plan: { label: ["계획대로", "As planned"], tone: "up" },
  fomo: { label: ["급하게 따라감", "Chased it"], tone: "warn" },
  revenge: { label: ["손실 직후 재진입", "Revenge entry"], tone: "down" },
  impulse: { label: ["새벽 충동", "Late-night impulse"], tone: "down" },
};

const KEY = "banns.journal.v1";
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

/** Monday 00:00 of the week before the one containing `now`. */
export function lastWeekStart(now = Date.now()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const sinceMonday = (d.getDay() + 6) % 7;
  return d.getTime() - (sinceMonday + 7) * DAY;
}

type Seed = [day: number, hh: number, mm: number, mins: number, symbol: TokenId, side: "long" | "short", lev: number, entry: number, exit: number, size: number, mood: Mood];

const SEEDS: Seed[] = [
  [0, 10, 20, 95, "BTC", "long", 5, 85200, 86450, 0.02, "plan"],
  [0, 21, 5, 140, "ETH", "long", 10, 3020, 3085, 0.8, "plan"],
  [1, 14, 30, 60, "SOL", "short", 5, 152, 149.1, 12, "plan"],
  [1, 23, 40, 35, "ETH", "long", 10, 3110, 3072, 1, "fomo"],
  [2, 0, 5, 18, "ETH", "long", 15, 3075, 3041, 1.5, "revenge"],
  [2, 1, 50, 42, "BTC", "short", 10, 86100, 86720, 0.03, "impulse"],
  [3, 11, 15, 180, "BNB", "long", 3, 668, 681, 3, "plan"],
  [3, 16, 40, 50, "BTC", "long", 5, 86900, 86310, 0.04, "plan"],
  [3, 17, 2, 12, "BTC", "long", 10, 86350, 86020, 0.05, "revenge"],
  [4, 13, 20, 75, "ETH", "short", 5, 3140, 3098, 1, "plan"],
  [5, 19, 45, 110, "SOL", "long", 5, 146.2, 149, 15, "plan"],
];

type Saved = { edits: Record<string, { mood?: Mood; note?: string }>; extra: Trade[] };

function read(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Saved;
      if (p && typeof p.edits === "object" && Array.isArray(p.extra)) return p;
    }
  } catch {
    /* fall through */
  }
  return { edits: {}, extra: [] };
}

let saved = read();
onScale(() => {
  cache = null;
  subs.forEach((f) => f());
});
let cache: Trade[] | null = null;
const subs = new Set<() => void>();

function commit(next: Saved) {
  saved = next;
  cache = null;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* keep in memory */
  }
  subs.forEach((f) => f());
}

function build(): Trade[] {
  const start = lastWeekStart();
  const seeds = SEEDS.map(([day, hh, mm, mins, symbol, side, leverage, entry, exit, size, mood], i): Trade => {
    const closedAt = start + day * DAY + hh * 60 * MIN + mm * MIN;
    // Written at sample prices: move the levels to the live market and the size the other way, so the dollars stay.
    const r = scaleOf(symbol);
    return { id: `j-${i}`, symbol, side, leverage, entry: entry * r, exit: exit * r, size: size / r, openedAt: closedAt - mins * MIN, closedAt, mood };
  });
  return [...saved.extra, ...seeds].map((x) => ({ ...x, ...saved.edits[x.id] })).sort((a, b) => b.closedAt - a.closedAt);
}

export function getTrades() {
  if (!cache) cache = build();
  return cache;
}

export function useJournal() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    getTrades,
    getTrades,
  );
}

export function editTrade(id: string, patch: { mood?: Mood; note?: string }) {
  commit({ ...saved, edits: { ...saved.edits, [id]: { ...saved.edits[id], ...patch } } });
}

/** Called when a position is closed in the app, so the journal keeps itself. */
export function addTrade(x: Omit<Trade, "id" | "mood">) {
  const trade: Trade = { ...x, id: `j-live-${x.closedAt}`, mood: "plan" };
  commit({ ...saved, extra: [trade, ...saved.extra] });
}

export function resetJournal() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
  saved = { edits: {}, extra: [] };
  cache = null;
  subs.forEach((f) => f());
}

export const tradePnl = (x: Trade) => (x.side === "long" ? 1 : -1) * (x.exit - x.entry) * x.size;
/** Return on the margin that was put up. */

export type WeekStats = {
  start: number;
  end: number;
  trades: Trade[];
  wins: number;
  losses: number;
  winRate: number;
  net: number;
  best: Trade | null;
  worst: Trade | null;
  /** Monday first. */
  days: { win: number; loss: number; net: number }[];
  planned: { n: number; wins: number; net: number };
  unplanned: { n: number; wins: number; net: number };
  revenge: number;
};

export function weekStats(all: Trade[], start = lastWeekStart()): WeekStats {
  const end = start + 7 * DAY;
  const trades = all.filter((x) => x.closedAt >= start && x.closedAt < end);
  const days = Array.from({ length: 7 }, () => ({ win: 0, loss: 0, net: 0 }));
  const planned = { n: 0, wins: 0, net: 0 };
  const unplanned = { n: 0, wins: 0, net: 0 };
  let best: Trade | null = null;
  let worst: Trade | null = null;
  let net = 0;
  let wins = 0;
  trades.forEach((x) => {
    const p = tradePnl(x);
    const d = days[Math.min(6, Math.floor((x.closedAt - start) / DAY))];
    const bucket = x.mood === "plan" ? planned : unplanned;
    net += p;
    d.net += p;
    bucket.n += 1;
    bucket.net += p;
    if (p >= 0) {
      wins += 1;
      d.win += 1;
      bucket.wins += 1;
    } else d.loss += 1;
    if (!best || p > tradePnl(best)) best = x;
    if (!worst || p < tradePnl(worst)) worst = x;
  });
  return {
    start,
    end,
    trades,
    wins,
    losses: trades.length - wins,
    winRate: trades.length ? Math.round((wins / trades.length) * 100) : 0,
    net,
    best,
    worst,
    days,
    planned,
    unplanned,
    revenge: trades.filter((x) => x.mood === "revenge").length,
  };
}

export const DAY_NAMES: Bi[] = [
  ["월", "Mon"],
  ["화", "Tue"],
  ["수", "Wed"],
  ["목", "Thu"],
  ["금", "Fri"],
  ["토", "Sat"],
  ["일", "Sun"],
];
