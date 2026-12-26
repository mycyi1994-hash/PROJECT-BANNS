import { localReply, type LocalModel } from "./local";
import type Anthropic from "@anthropic-ai/sdk";
import { distance, valid } from "@banns/watch/engine";
import { kstTime } from "@banns/watch/voice";
import { fetchEvidence, packCharts, unpackCharts, type ChartView } from "@banns/agent/market";
import {
  readBook,
  readLiquidations,
  readOnchain,
  readPositioning,
  readWhales,
  type Reading,
} from "@banns/agent/readings";
import { Assistant, type Turn } from "@banns/agent/brain";
import { walletLines, walletPosition, type WalletView } from "@banns/agent/walletview";
import { decisionLines } from "@banns/agent/record";
import { VaultClient } from "@banns/agent/chain";
import type { Desk, Memory, Position, Task } from "@banns/agent/tools";
import type { AgentKeys } from "@banns/agent/keys";
import type { Db, User } from "./db";
import type { Registry } from "./registry";

export type ChatReply = {
  text: string;
  verified: boolean;
  /** The user's own sentence Banns offers to keep as a principle. Not saved until they agree. */
  offer?: string;
  /** Charts to draw under the reply. */
  charts?: ChartView[];
  /** What the kernel and the vault did this turn, without arguments the app does not need. */
  actions: { tool: string; state: string; summary?: string }[];
};
export type ChatOptions = {
  /** Called with each checked sentence as it is ready. */
  onText?: (text: string) => void;
  /** A voice call: the caller supplies what was said so far and stores the exchange itself. */
  voice?: boolean;
  history?: Turn[];
  /** Their own wallet, as the app they are using reads it. */
  wallet?: WalletView;
};
export type Chat = (
  user: User,
  text: string,
  thread?: string,
  signal?: AbortSignal,
  how?: ChatOptions,
) => Promise<ChatReply>;

/** Claude calls: per user an hour and a day, and for the whole server a day. Counted in the database. */
export const CHAT_LIMITS = { hour: 30, day: 200, serverDay: 1000 };
/** Spoken turns are short and many: about an hour of steady talk, a few times a day. */
export const VOICE_LIMITS = { hour: 240, day: 600, serverDay: 5000 };
/** "네", "응 남겨 줘", "yes please": an answer to Banns' offer to keep a principle, and nothing else. */
const YES =
  /^(?:응+|어+|네+|넵|예|그래|좋아|ㅇㅇ|ㅇㅋ|오케이|yes|yeah|yep|sure|ok(?:ay)?|please do|do it|save it)?[\s,.!~]*(?:요[\s,.!~]*)?(?:(?:그렇게|그거|그걸로|꼭)\s*)?(?:(?:남겨|저장해|기억해|적어|그렇게 해|해)\s*(?:줘|주세요|둬|두세요|줄래)(?:요)?|please|save it|keep it)?[\s.!~]*$/i;
const OFFER_TTL = 15 * 60000;

/** Public 24h tickers from Binance spot market data (the public mirror: no key, fewer region blocks). */
export async function tickers(symbols: string[], fetcher: typeof fetch, now: () => number) {
  if (
    !Array.isArray(symbols) ||
    !symbols.length ||
    symbols.length > 5 ||
    symbols.some((s) => typeof s !== "string" || !/^[A-Z0-9]{5,20}$/.test(s))
  )
    throw Error("prices");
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
  return rows.map((x) => {
    const price = Number(x?.lastPrice),
      changePct = Number(x?.priceChangePercent);
    if (
      !x ||
      !expected.delete(x.symbol) ||
      !Number.isFinite(price) ||
      price <= 0 ||
      typeof x.priceChangePercent !== "string" ||
      !x.priceChangePercent.trim() ||
      !Number.isFinite(changePct) ||
      !Number.isSafeInteger(x.closeTime) ||
      at - x.closeTime > 120000 ||
      x.closeTime > at + 5000
    )
      throw Error("prices");
    return {
      symbol: String(x.symbol),
      price,
      changePct,
      source: "Binance Spot",
      at: new Date(x.closeTime).toISOString(),
    };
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
  // One look-up serves everyone asking in the next seconds: the sources are public and the same for all.
  const seen = new Map<string, { at: number; got: Promise<Reading> }>();
  const looked = (key: string, seconds: number, get: () => Promise<Reading>) => {
    const had = seen.get(key),
      at = Date.now();
    if (had && at - had.at < seconds * 1000) return had.got;
    const got = get();
    seen.set(key, { at, got });
    got.catch(() => seen.delete(key));
    return got;
  };
  /** The principle last offered in each conversation, waiting for a yes. */
  const offers = new Map<string, { quote: string; until: number }>();
  return async (u, text, thread = "", signal, how = {}) => {
    if (typeof text !== "string" || !text.trim() || text.length > 2000) throw Error("chat");
    const at = now();
    // Counted before the model is called, so a failed or slow reply still uses up the allowance.
    if (how.voice) o.db.spend("talk", u.id, at, VOICE_LIMITS);
    else o.db.spend("chat", u.id, at, limits);

    const scope = o.db.scope(u.id);
    // A sample position must never be discussed as the user's own: the partner server reads real ones only.
    const service =
      (o.discussionOnly && o.registry.simulated) || o.registry.missing(u).length ? undefined : o.registry.get(u.id);
    const history =
      how.history ?? scope.history(32, thread).map((m) => ({ role: m.role, text: unpackCharts(m.body).text }) as Turn);
    const slot = u.id + ":" + thread;
    const offered = offers.get(slot);
    offers.delete(slot);
    // A yes to the offer is the user's permission, for exactly the sentence that was shown to them.
    const kept =
      offered && offered.until > at && /\p{L}/u.test(text) && YES.test(text.trim()) ? offered.quote : undefined;
    const charts: ChartView[] = [];
    const desk: Desk = {
      chart: (view) => {
        const same = charts.findIndex((c) => c.symbol === view.symbol);
        // Walls and liquidation zones asked for together go on one chart of that pair.
        const was = same >= 0 ? charts.splice(same, 1)[0] : undefined;
        const levels = [...(was?.levels ?? []), ...(view.levels ?? [])].slice(0, 8);
        const level = view.level ?? was?.level;
        if (charts.length < 2)
          charts.push({ ...view, ...(level ? { level } : {}), ...(levels.length ? { levels } : {}) });
      },
      readings: {
        book: (symbol) => looked("book:" + symbol, 20, () => readBook(symbol, fetcher, now())),
        positioning: (symbol) => looked("positioning:" + symbol, 30, () => readPositioning(symbol, fetcher, now())),
        liquidations: (symbol) => looked("liquidations:" + symbol, 30, () => readLiquidations(symbol, fetcher, now())),
        whales: (symbol) => looked("whales:" + symbol, 120, () => readWhales(symbol, fetcher, now())),
        onchain: () => looked("onchain", 300, () => readOnchain(fetcher, now())),
      },
      // Someone who speaks Korean is answered in Korean, whatever language the app is set to.
      lang: u.lang === "en" && !/[가-힣]/.test(text) ? "en" : "ko",
      now,
      async position(): Promise<Position> {
        if (how.wallet) return { ...walletPosition(how.wallet), time: kstTime(how.wallet.at) + " KST" } as Position;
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
      account: !!service || !!how.wallet,
      wallet: how.wallet ? () => walletLines(how.wallet!) : undefined,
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
      trades: how.wallet ? async () => how.wallet!.trades : service ? () => service.trades() : undefined,
      vault:
        o.keys && !u.vault.startsWith("watch:")
          ? new VaultClient(u.vault, o.keys.account(u.id, 97), o.rpc, fetcher)
          : undefined,
      ownAddress: u.vault.startsWith("watch:") ? undefined : u.owner,
      inbox: () => scope.inbox().map((m) => ({ from: "user-forwarded", text: m.body, at: m.at })),
      memories: () =>
        scope
          .memories()
          .map(
            (m) => ({ id: Number(m.id), kind: String(m.kind), text: String(m.body), at: Number(m.created) }) as Memory,
          ),
      decisions: () => decisionLines(scope.reflections(), now()),
      brief: () => {
        const b = scope.briefs(1)[0];
        return b && b.at > now() - 86400000 ? b.text : undefined;
      },
      heard: () => history.filter((t) => t.role === "user").map((t) => t.text),
      offer: (quote) => void offers.set(slot, { quote, until: now() + OFFER_TTL }),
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
    const reply = await (
      o.local
        ? localReply(
            text,
            history,
            desk.memories().map((m) => m.text),
            desk.lang === "ko",
            o.local,
            fetcher,
            now,
            undefined,
            signal,
          )
        : new Assistant({ client: o.client!, desk, model: o.model }).reply(text, history, {
            onText: how.onText,
            voice: how.voice,
            signal,
            note:
              kept &&
              `They just agreed to keep "${kept}" as a principle, and it is saved. Acknowledge it in a few words.`,
          })
    ).catch((e) => {
      if (offered && !offers.has(slot)) offers.set(slot, offered);
      throw e;
    });
    if (signal?.aborted || scope.epochs.chat !== epoch || !o.db.user(u.id)) {
      if (offered && !offers.has(slot)) offers.set(slot, offered);
      throw Error("chat");
    }
    // Saved only once this turn stands: a "yes…" the user talked over becomes a longer sentence next time.
    if (kept && !scope.memories().some((m) => m.body === kept)) scope.remember("decision", kept, "user", at);
    if (!how.voice) {
      scope.say("user", text, at, thread);
      scope.say("assistant", packCharts(reply.text, charts), now(), thread);
    }
    if ("actions" in reply) {
      how.onText?.(reply.text);
      return reply;
    }
    return {
      text: reply.text,
      verified: reply.verified,
      ...(reply.offer ? { offer: reply.offer } : {}),
      ...(charts.length ? { charts } : {}),
      actions: [
        ...(kept ? [{ tool: "remember", state: "done", summary: "kept" }] : []),
        ...reply.events.flatMap((e) =>
          e.type === "tool" && e.state !== "running" ? [{ tool: e.tool, state: e.state, summary: e.summary }] : [],
        ),
      ],
    };
  };
}
