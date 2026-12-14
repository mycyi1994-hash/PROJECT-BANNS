import * as prices from "./prices";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { num, t, type Text } from "./i18n";
import { addTrade } from "./journal";
import {
  DAY_MS,
  MINUTE,
  hex,
  pnl,
  seedActivity,
  seedHoldings,
  seedMarket,
  seedPositions,
  seedRules,
  seedTasks,
  seedVault,
  seedVenues,
  txHash,
  uid,
  type Activity,
  type ActivityKind,
  type Effect,
  type Holding,
  type Market,
  type Position,
  type Receipt,
  type Rule,
  type Task,
  type TokenId,
  type Vault,
  type Venue,
} from "./model";

const KEY = "banns.state.v3";

type Persisted = {
  vault: Vault;
  rules: Rule[];
  activity: Activity[];
  holdings: Holding[];
  positions: Position[];
  venues: Venue[];
  tasks: Task[];
  /** Unlimited token permissions still open in the wallet. */
  allowances: number;
  day: string;
};

function today() {
  return new Date().toDateString();
}

function load(dailyLimit: number): Persisted {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Persisted;
      if (p.vault && Array.isArray(p.rules) && Array.isArray(p.activity)) {
        // A new day resets the spending counter, like the contract does.
        if (p.day !== today()) p.vault = { ...p.vault, usedToday: 0 };
        return { ...p, allowances: p.allowances ?? 1, day: today() };
      }
    }
  } catch {
    /* fall through to seeds */
  }
  return {
    vault: seedVault(dailyLimit),
    rules: seedRules(dailyLimit),
    activity: seedActivity(),
    holdings: seedHoldings(),
    positions: seedPositions(),
    venues: seedVenues(),
    tasks: seedTasks(),
    allowances: 1,
    day: today(),
  };
}

/** `hash` is given only when the entry has a real transaction behind it. */
export type LogInput = { kind: ActivityKind; title: Text; amount?: string; code?: string; hash?: string };

export type Store = Persisted & {
  market: Market;
  now: number;
  /** Net worth in USD across holdings and open positions. */
  total: number;
  /** Value change over 24 h, in USD and percent. */
  dayChange: { usd: number; pct: number };
  remaining: number;
  price: (token: TokenId) => number;
  balance: (token: TokenId) => number;
  hasRule: (kind: Rule["kind"]) => Rule | undefined;
  /** Apply a signed approval. Returns the on-chain receipt. */
  execute: (effect: Effect, title: Text, amount?: string) => Receipt;
  log: (entry: LogInput) => void;
  /** Count a refusal against the rule that caused it and record it. */
  block: (kind: Rule["kind"] | null, entry: Omit<LogInput, "kind">) => void;
  addRule: (rule: Extract<Effect, { kind: "rule" }>["rule"]) => Rule;
  requestUnlock: (id: string) => void;
  cancelUnlock: (id: string) => void;
  /** Lowering the daily limit applies at once. Raising it waits 24 hours. Returns "now" or "later". */
  changeLimit: (n: number) => "now" | "later";
  cancelLimitChange: () => void;
  setPaused: (paused: boolean) => void;
  setVenues: (v: Venue[]) => void;
  setTasks: (fn: (t: Task[]) => Task[]) => void;
  reset: () => void;
};

const Ctx = createContext<Store | null>(null);

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("StoreProvider missing");
  return s;
}

export function StoreProvider({ dailyLimit, children }: { dailyLimit: number; children: ReactNode }) {
  const [state, setState] = useState<Persisted>(() => load(dailyLimit));
  const [market, setMarket] = useState<Market>(seedMarket);
  const [now, setNow] = useState(Date.now());
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage unavailable: state lives in memory for this visit */
    }
  }, [state]);

  // Live prices from Binance's public data. Until the first answer, or if it never comes, the sample prices drift a little.
  const live = useRef(false);
  useEffect(() => {
    if (document.documentElement.dataset.export === "demo") return;
    let alive = true;
    const pull = (withLines: boolean) =>
      (async () => {
        const p = prices;
        const [t, l] = await Promise.all([p.tickers(), withLines ? p.lines() : undefined]);
        if (!alive || !Object.keys(t).length) return;
        live.current = true;
        setMarket((m) => p.merge(m, t, l));
        // The sample position was opened at sample prices: move it the way the trade history moves.
        setState((x) => {
          const moved = x.positions.map((q) => {
            const price = t[q.symbol]?.price;
            const r = p.scaleOf(q.symbol);
            return price && r !== 1 && Math.abs(q.entry / price - 1) > 0.3 ? { ...q, entry: q.entry * r, size: q.size / r } : q;
          });
          return moved.some((q, i) => q !== x.positions[i]) ? { ...x, positions: moved } : x;
        });
      })();
    pull(true).catch(() => {});
    const id = window.setInterval(() => document.visibilityState === "visible" && pull(false).catch(() => {}), 20_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (live.current) return;
      setMarket((m) => {
        const next = { ...m };
        (Object.keys(m) as TokenId[]).forEach((k) => {
          if (k === "USDC" || k === "USDT") return;
          const step = (Math.random() - 0.5) * 0.0012;
          const price = m[k].price * (1 + step);
          next[k] = { ...m[k], price, change: m[k].change + step * 100 };
        });
        return next;
      });
    }, 3500);
    return () => window.clearInterval(id);
  }, []);

  // A clock for countdowns; also finishes rule removals whose timelock has passed.
  useEffect(() => {
    const id = window.setInterval(() => {
      const n = Date.now();
      setNow(n);
      const s = stateRef.current;
      const pending = s.vault.pendingLimit;
      if (pending && pending.at <= n) {
        setState((x) => ({
          ...x,
          vault: { ...x.vault, dailyLimit: pending.value, pendingLimit: undefined },
          rules: x.rules.map((r) => (r.kind === "daily-limit" ? { ...r, value: pending.value } : r)),
        }));
      }
      if (s.rules.some((r) => r.status === "unlocking" && r.unlockAt && r.unlockAt <= n)) {
        setState((x) => ({ ...x, rules: x.rules.filter((r) => !(r.status === "unlocking" && r.unlockAt && r.unlockAt <= n)) }));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const push = useCallback((x: Persisted, entry: LogInput): Persisted => {
    const seq = (x.activity[0]?.seq ?? 0) + 1;
    const item: Activity = { ...entry, id: uid(), seq, at: Date.now(), hash: entry.hash ?? txHash() };
    return { ...x, activity: [item, ...x.activity] };
  }, []);

  const api = useMemo(() => {
    const price = (token: TokenId) => market[token].price;
    const balance = (token: TokenId) => state.holdings.filter((h) => h.token === token).reduce((a, h) => a + h.amount, 0);
    const spot = state.holdings.reduce((a, h) => a + h.amount * price(h.token), 0);
    const perp = state.positions.reduce((a, p) => a + p.margin + pnl(p, price(p.symbol)), 0);
    const total = spot + perp;
    const dayUsd =
      state.holdings.reduce((a, h) => a + (h.amount * price(h.token) * market[h.token].change) / 100, 0) +
      state.positions.reduce((a, p) => a + (p.side === "long" ? 1 : -1) * p.size * price(p.symbol) * (market[p.symbol].change / 100), 0);

    const move = (holdings: Holding[], token: TokenId, delta: number, venue: Holding["venue"] = "metamask") => {
      const i = holdings.findIndex((h) => h.token === token && h.venue === venue);
      if (i >= 0) return holdings.map((h, j) => (j === i ? { ...h, amount: Math.max(0, h.amount + delta) } : h));
      return delta > 0 ? [...holdings, { token, amount: delta, venue }] : holdings;
    };

    const store: Store = {
      ...state,
      market,
      now,
      total,
      dayChange: { usd: dayUsd, pct: total ? (dayUsd / (total - dayUsd)) * 100 : 0 },
      remaining: Math.max(0, state.vault.dailyLimit - state.vault.usedToday),
      price,
      balance,
      hasRule: (kind) => state.rules.find((r) => r.kind === kind && r.status === "active"),
      execute(effect, title, amount) {
        const receipt: Receipt = { hash: txHash(), block: 46_218_000 + Math.floor(Math.random() * 9000), fee: "$0.03", at: Date.now() };
        // A closed position writes its own journal entry.
        if (effect.kind === "close") {
          const p = state.positions.find((q) => q.id === effect.positionId);
          if (p) addTrade({ symbol: p.symbol, side: p.side, leverage: p.leverage, entry: p.entry, exit: price(p.symbol), size: p.size * effect.fraction, openedAt: receipt.at - 2 * DAY_MS, closedAt: receipt.at });
        }
        setState((x) => {
          let next = x;
          if (effect.kind === "send") {
            next = { ...next, holdings: move(next.holdings, effect.token, -effect.amount), vault: { ...next.vault, usedToday: next.vault.usedToday + Math.round(effect.amount * price(effect.token)) } };
          } else if (effect.kind === "swap") {
            // Swaps and margin stay inside your own accounts, so they do not use the daily limit.
            next = { ...next, holdings: move(move(next.holdings, effect.from, -effect.amountIn), effect.to, effect.amountOut) };
          } else if (effect.kind === "margin") {
            next = {
              ...next,
              holdings: move(next.holdings, "USDC", -effect.amount, "binance"),
              positions: next.positions.map((p) => (p.id === effect.positionId ? { ...p, margin: p.margin + effect.amount } : p)),
            };
          } else if (effect.kind === "close") {
            const p = next.positions.find((q) => q.id === effect.positionId);
            if (p) {
              const realized = pnl(p, price(p.symbol)) * effect.fraction;
              const freed = p.margin * effect.fraction + realized;
              const rest = effect.fraction >= 1 ? [] : [{ ...p, size: p.size * (1 - effect.fraction), margin: p.margin * (1 - effect.fraction) }];
              const cooldown = next.rules.find((r) => r.kind === "cooldown" && r.status === "active");
              next = {
                ...next,
                holdings: move(next.holdings, "USDC", freed, "binance"),
                positions: next.positions.flatMap((q) => (q.id === p.id ? rest : [q])),
                vault: realized < 0 && cooldown ? { ...next.vault, cooldownUntil: Date.now() + (cooldown.value ?? 30) * MINUTE } : next.vault,
              };
            }
          } else if (effect.kind === "freeze") {
            next = { ...next, vault: { ...next.vault, paused: effect.on } };
          } else if (effect.kind === "revoke") {
            next = { ...next, allowances: Math.max(0, next.allowances - 1) };
          } else if (effect.kind === "rule" && effect.rule.kind === "daily-limit" && effect.rule.value) {
            next = applyLimit(next, effect.rule.value);
          } else if (effect.kind === "rule") {
            const rule: Rule = { ...effect.rule, id: uid(), status: "active", createdAt: Date.now(), blocked: 0, tx: receipt.hash };
            next = { ...next, rules: [rule, ...next.rules.filter((r) => r.kind !== rule.kind || r.builtin)] };
          }
          const kind: ActivityKind = effect.kind === "rule" ? "rule" : effect.kind === "freeze" ? "freeze" : "approved";
          const seq = (next.activity[0]?.seq ?? 0) + 1;
          return { ...next, activity: [{ id: uid(), seq, at: receipt.at, kind, title, amount, hash: receipt.hash }, ...next.activity] };
        });
        return receipt;
      },
      log(entry) {
        setState((x) => push(x, entry));
      },
      block(kind, entry) {
        setState((x) => {
          const rules = kind ? x.rules.map((r) => (r.kind === kind && r.status === "active" ? { ...r, blocked: r.blocked + 1 } : r)) : x.rules;
          return push({ ...x, rules }, { ...entry, kind: "blocked" });
        });
      },
      addRule(draft) {
        const rule: Rule = { ...draft, id: uid(), status: "active", createdAt: Date.now(), blocked: 0, tx: txHash() };
        setState((x) => {
          const next: Persisted = { ...x, rules: [rule, ...x.rules.filter((r) => r.kind !== rule.kind || r.builtin)] };
          return push(next, {
            kind: "rule",
            title: [`규칙 서명: ${typeof rule.title === "string" ? rule.title : rule.title[0]}`, `Rule signed: ${typeof rule.title === "string" ? rule.title : rule.title[1]}`],
          });
        });
        return rule;
      },
      requestUnlock(id) {
        setState((x) =>
          push(
            { ...x, rules: x.rules.map((r) => (r.id === id && !r.builtin ? { ...r, status: "unlocking", unlockAt: Date.now() + DAY_MS } : r)) },
            { kind: "rule", title: ["규칙 해제 요청", "Rule removal requested"] },
          ),
        );
      },
      cancelUnlock(id) {
        setState((x) => ({ ...x, rules: x.rules.map((r) => (r.id === id ? { ...r, status: "active", unlockAt: undefined } : r)) }));
      },
      changeLimit(nLimit) {
        const later = nLimit > state.vault.dailyLimit;
        setState((x) =>
          push(
            applyLimit(x, nLimit),
            later
              ? { kind: "rule", title: [`하루 한도 ${num(nLimit)} USDC로 올리기 요청`, `Requested a higher daily limit: ${num(nLimit)} USDC`] }
              : { kind: "rule", title: [`하루 한도 ${num(nLimit)} USDC로 낮춤`, `Daily limit lowered to ${num(nLimit)} USDC`] },
          ),
        );
        return later ? "later" : "now";
      },
      cancelLimitChange() {
        setState((x) => ({ ...x, vault: { ...x.vault, pendingLimit: undefined } }));
      },
      setPaused(paused) {
        setState((x) =>
          push(
            { ...x, vault: { ...x.vault, paused } },
            paused
              ? { kind: "freeze", title: ["긴급 정지", "Emergency freeze"] }
              : { kind: "freeze", title: ["정지 해제", "Freeze lifted"] },
          ),
        );
      },
      setVenues(v) {
        setState((x) => ({ ...x, venues: v }));
      },
      setTasks(fn) {
        setState((x) => ({ ...x, tasks: fn(x.tasks) }));
      },
      reset() {
        try {
          localStorage.removeItem(KEY);
        } catch {
          /* nothing stored */
        }
      },
    };
    return store;
  }, [state, market, now, push]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

/** Short pseudo address for a spender or payee that is not in contacts. */
export const randomAddress = () => `0x${hex(40)}`;

/** Tightening the limit is instant; loosening it waits out the timelock. */
function applyLimit(x: Persisted, value: number): Persisted {
  if (value > x.vault.dailyLimit) return { ...x, vault: { ...x.vault, pendingLimit: { value, at: Date.now() + DAY_MS } } };
  return {
    ...x,
    vault: { ...x.vault, dailyLimit: value, pendingLimit: undefined },
    rules: x.rules.map((r) => (r.kind === "daily-limit" ? { ...r, value } : r)),
  };
}

export const cooldownLeft = (s: Store) => (s.vault.cooldownUntil && s.vault.cooldownUntil > s.now ? s.vault.cooldownUntil - s.now : 0);

export const vaultStatus = (s: Store): { label: string; tone: "up" | "warn" | "down" } =>
  s.vault.paused
    ? { label: t("정지됨", "Frozen"), tone: "down" }
    : cooldownLeft(s)
      ? { label: t("주문 멈춤", "Orders paused"), tone: "warn" }
      : { label: t("지키는 중", "Protecting"), tone: "up" };
