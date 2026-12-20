import { localReply, type LocalModel } from "./local";
import type Anthropic from "@anthropic-ai/sdk";
import { distance, valid } from "@banns/watch/engine";
import { kstTime } from "@banns/watch/voice";
import { fetchEvidence } from "@banns/agent/market";
import { Assistant } from "@banns/agent/brain";
import { VaultClient } from "@banns/agent/chain";
import type { Desk, Memory, Position, Task } from "@banns/agent/tools";
import type { AgentKeys } from "@banns/agent/keys";
import type { Db, User } from "./db";
import type { Registry } from "./registry";

export type ChatReply = {
  text: string;
  verified: boolean;
  /** What the kernel and the vault did this turn, without arguments the app does not need. */
  actions: { tool: string; state: string; summary?: string }[];
};
export type Chat = (user: User, text: string, thread?: string, signal?: AbortSignal) => Promise<ChatReply>;

/** Claude calls: per user an hour and a day, and for the whole server a day. Counted in the database. */
export const CHAT_LIMITS = { hour: 30, day: 200, serverDay: 1000 };

/** Public 24h tickers from Binance spot market data (the public mirror: no key, fewer region blocks). */
export async function tickers(symbols: string[], fetcher: typeof fetch, now: () => number) {
  if (!Array.isArray(symbols) || !symbols.length || symbols.length > 5 ||
    symbols.some(s => typeof s !== "string" || !/^[A-Z0-9]{5,20}$/.test(s))) throw Error("prices");
  const q = encodeURIComponent(JSON.stringify(symbols.slice(0, 5)));
  const r = await fetcher("https://data-api.binance.vision/api/v3/ticker/24hr?symbols=" + q, {
    signal: AbortSignal.timeout(4000),
    redirect: "error",
  });
  if (!r.ok) throw Error("prices");
  const rows = await r.json();
  const at = now();
  const expected = new Set(symbols);
  if (!Array.isArray(rows) || rows.length !== expected.size) throw Error("prices");
  return rows.map(x => {
    const price = Number(x?.lastPrice), changePct = Number(x?.priceChangePercent);
    if (!x || !expected.delete(x.symbol) || !Number.isFinite(price) || price <= 0 ||
      typeof x.priceChangePercent !== "string" || !x.priceChangePercent.trim() || !Number.isFinite(changePct) ||
      !Number.isSafeInteger(x.closeTime) || at - x.closeTime > 120000 || x.closeTime > at + 5000) throw Error("prices");
    return { symbol: String(x.symbol), price, changePct, source: "Binance Spot", at: new Date(x.closeTime).toISOString() };
  });
}

/**
 * The chat assistant for many users. Each message builds a Desk over that one user's rows, watch,
 * exchange reading and vault (with that user's own derived agent key), so no tool can reach another user.
 */
export function chat(o: {
  db: Db;
  registry: Registry;
  client?: Anthropic;
  local?: LocalModel;
  keys?: AgentKeys;
  rpc?: string;
  model?: string;
  /** Never pass simulated positions or habits into a real discussion. */
  discussionOnly?: boolean;
  fetcher?: typeof fetch;
  now?: () => number;
  /** Overrides CHAT_LIMITS (the server-wide daily cap comes from BANNS_CHAT_PER_DAY). */
  limits?: Partial<typeof CHAT_LIMITS>;
}): Chat {
  if (o.local && (!o.discussionOnly || o.client)) throw Error("local discussion only");
  if (!o.client && !o.local) throw Error("missing model");
  const limits = { ...CHAT_LIMITS, ...o.limits };
  const now = o.now ?? Date.now;
  const fetcher = o.fetcher ?? fetch;
  return async (u, text, thread = "", signal) => {
    if (typeof text !== "string" || !text.trim() || text.length > 2000) throw Error("chat");
    const at = now();
    // Counted before the model is called, so a failed or slow reply still uses up the allowance.
    o.db.spend("chat", u.id, at, limits);

    const scope = o.db.scope(u.id);
    const service = o.discussionOnly || o.registry.missing(u).length ? undefined : o.registry.get(u.id);
    const desk: Desk = {
      lang: u.lang === "en" ? "en" : "ko",
      now,
      async position(): Promise<Position> {
        if (!service) return { status: "not_connected" };
        const r = await service.fresh();
        if (typeof r === "string") return { status: r };
        if (!valid(r, now())) return { status: "unavailable" };
        const pnl =
          r.size !== undefined && r.entry !== undefined
            ? Math.round((r.side === "LONG" ? 1 : -1) * (r.mark - r.entry) * r.size * 100) / 100
            : undefined;
        return {
          status: "ok",
          symbol: "BTCUSDT",
          side: r.side,
          mark: r.mark,
          liquidation: r.liq,
          distancePct: Math.round(distance(r) * 100) / 100,
          size: r.size,
          entry: r.entry,
          leverage: r.leverage,
          unrealizedPnl: pnl,
          at: r.at,
          time: kstTime(r.at) + " KST",
        };
      },
      watch() {
        if (!service) return { status: "not_connected" };
        const v = service.view,
          s = v.state;
        return {
          active: s.active,
          mode: s.mode,
          thresholdPct: s.rule.threshold,
          until: s.rule.continuous ? "until stopped" : kstTime(s.rule.until).slice(0, 5) + " KST",
          health: s.health,
          incidents: s.records.slice(0, 3).map((r) => ({
            began: kstTime(r.began) + " KST",
            distanceAtTrigger: Math.round(distance(r.trigger) * 100) / 100,
            delivery: r.delivery,
            acknowledged: !!r.acknowledged,
          })),
          calls: scope.calls().slice(-3),
        };
      },
      candles: async (symbol, interval) => (await fetchEvidence(symbol, interval, fetcher, now)).facts,
      prices: (symbols) => tickers(symbols, fetcher, now),
      trades: service ? () => service.trades() : undefined,
      vault: o.keys && !u.vault.startsWith("watch:") ? new VaultClient(u.vault, o.keys.account(u.id, 97), o.rpc, fetcher) : undefined,
      ownAddress: u.vault.startsWith("watch:") ? undefined : u.owner,
      inbox: () => scope.inbox().map((m) => ({ from: "user-forwarded", text: m.body, at: m.at })),
      memories: () =>
        scope
          .memories()
          .map(
            (m) => ({ id: Number(m.id), kind: String(m.kind), text: String(m.body), at: Number(m.created) }) as Memory,
          ),
      remember: (kind, body) => scope.remember(kind, body, "user", now()),
      tasks: () =>
        scope.tasks().map(
          (t) =>
            ({
              id: Number(t.id),
              kind: String(t.kind),
              args: JSON.parse(String(t.args)),
              status: String(t.status),
              next: t.next_at === null ? null : Number(t.next_at),
            }) as Task,
        ),
      addTask: (kind, args, next) =>
        kind === "night_watch" ? scope.addTask(kind, args, next) : scope.replaceDaily(kind, args, next),
      cancelTask: (id) => scope.cancelTask(id),
      said: () => text,
      tz: () => u.tz,
      record: (tool, args, verdict, tx, result) => scope.act(tool, args, verdict, now(), tx, result),
    };
    const epoch = scope.epochs.chat;
    const history = scope.history(32, thread).map((m) => ({ role: m.role, text: m.body }));
    const reply = o.local
      ? await localReply(text, history, desk.memories().map(m => m.text), desk.lang === "ko", o.local, fetcher, now, undefined, signal)
      : await new Assistant({ client: o.client!, desk, model: o.model }).reply(text, history);
    if (signal?.aborted || scope.epochs.chat !== epoch || !o.db.user(u.id)) throw Error("chat");
    scope.say("user", text, at, thread);
    scope.say("assistant", reply.text, now(), thread);
    if ("actions" in reply) return reply;
    return {
      text: reply.text,
      verified: reply.verified,
      actions: reply.events.flatMap((e) =>
        e.type === "tool" && e.state !== "running" ? [{ tool: e.tool, state: e.state, summary: e.summary }] : [],
      ),
    };
  };
}
