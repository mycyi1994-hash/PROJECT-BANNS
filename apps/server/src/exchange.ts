import { createHmac } from "node:crypto";
import WebSocket from "ws";
import { FRESH, type Observation } from "@banns/watch/engine";
import { roundTrips, type ClosedTrade, type Fill } from "@banns/agent/habits";

export interface Feed {
  inspect(): Promise<Observation>;
  start(wake: () => void): void;
  stop(): void;
  read(force: boolean): Promise<Observation>;
  /** Closed trades from the last days, for the habits the assistant talks about. */
  trades?(days?: number): Promise<ClosedTrade[] | "unsupported" | "unavailable">;
}
type Row = Record<string, unknown>;
const row = (o: unknown): o is Row => !!o && typeof o === "object" && !Array.isArray(o);
const writeFlags = [
  "enableWithdrawals",
  "enableInternalTransfer",
  "enableMargin",
  "enableFutures",
  "permitsUniversalTransfer",
  "enableVanillaOptions",
  "enableSpotAndMarginTrading",
];
export function readOnly(p: unknown) {
  return (
    row(p) &&
    p.enableReading === true &&
    writeFlags.every((key) => p[key] === false) &&
    Object.entries(p).every(
      ([k, v]) => !/^enable|^permits/.test(k) || ["enableReading", "enableFixReadOnly"].includes(k) || v === false,
    )
  );
}
export function position(account: unknown, symbols: unknown, positions: unknown, at: number): Observation {
  if (
    !row(account) ||
    account.dualSidePosition !== false ||
    account.multiAssetsMargin !== false ||
    !Array.isArray(symbols) ||
    symbols.length !== 1 ||
    !row(symbols[0]) ||
    symbols[0].symbol !== "BTCUSDT" ||
    symbols[0].marginType !== "ISOLATED"
  )
    return "unsupported";
  if (!Array.isArray(positions)) return "unavailable";
  if (!positions.length) return "closed";
  if (positions.length !== 1 || !row(positions[0])) return "unsupported";
  const p = positions[0];
  if (
    p.symbol !== "BTCUSDT" ||
    p.positionSide !== "BOTH" ||
    (p.marginType !== undefined && String(p.marginType).toUpperCase() !== "ISOLATED")
  )
    return "unsupported";
  const decimal = (x: unknown) => (typeof x === "string" && /^-?\d+(?:\.\d+)?$/.test(x) ? Number(x) : NaN);
  const amount = decimal(p.positionAmt),
    mark = decimal(p.markPrice),
    liq = decimal(p.liquidationPrice);
  if (!Number.isFinite(amount)) return "unavailable";
  if (amount === 0) return "closed";
  if (!Number.isFinite(mark) || !Number.isFinite(liq) || mark <= 0 || liq <= 0) return "unavailable";
  // Details for spoken answers only; a missing or odd value is left out, never guessed.
  const entry = decimal(p.entryPrice),
    leverage = Number(symbols[0].leverage);
  return {
    side: amount > 0 ? "LONG" : "SHORT",
    mark,
    liq,
    at,
    size: Math.abs(amount),
    ...(entry > 0 && { entry }),
    ...(Number.isInteger(leverage) && leverage >= 1 && leverage <= 125 && { leverage }),
  };
}

/** Exchange fill rows to fills; any malformed row makes the whole answer unusable rather than partial. */
/** Fills per userTrades answer, and answers per 7-day window before the read gives up. */
const PAGE = 1000,
  MAX_PAGES = 20;
export function fillsFrom(rows: unknown): Fill[] | undefined {
  if (!Array.isArray(rows)) return undefined;
  const num = (x: unknown) => (typeof x === "string" && /^-?\d+(?:\.\d+)?$/.test(x) ? Number(x) : NaN);
  const out: Fill[] = [];
  for (const r of rows) {
    if (!row(r) || r.symbol !== "BTCUSDT" || (r.side !== "BUY" && r.side !== "SELL") || !Number.isSafeInteger(r.time))
      return undefined;
    const f = {
      symbol: "BTCUSDT",
      side: r.side,
      price: num(r.price),
      qty: num(r.qty),
      realizedPnl: num(r.realizedPnl),
      // Fees in BNB or another asset are left out rather than converted at a guessed price.
      commission: r.commissionAsset === "USDT" ? num(r.commission) : 0,
      time: r.time as number,
      ...(Number.isSafeInteger(r.id) && { id: r.id as number }),
    } as Fill;
    if (![f.price, f.qty, f.realizedPnl, f.commission].every(Number.isFinite)) return undefined;
    out.push(f);
  }
  return out;
}

/** `ip`: the key was vetted with an IP restriction and must keep it. */
type Key = { key: string; secret: string; ip?: boolean };
type Route =
  | "/sapi/v1/account/apiRestrictions"
  | "/fapi/v1/accountConfig"
  | "/fapi/v1/symbolConfig"
  | "/fapi/v3/positionRisk"
  | "/fapi/v1/userTrades";
const fapi = "https://fapi.binance.com";
/** Request weight per route, from Binance's docs. A listen-key call weighs 1. */
const WEIGHT: Record<Route, number> = {
  "/sapi/v1/account/apiRestrictions": 1,
  "/fapi/v1/accountConfig": 5,
  "/fapi/v1/symbolConfig": 5,
  "/fapi/v3/positionRisk": 5,
  "/fapi/v1/userTrades": 5,
};
/**
 * Binance counts request weight per server IP, not per API key, and bans the IP after repeated 429s.
 * Every user's client on this server draws from one budget per host and backs off together.
 */
export class Weights {
  private used = new Map<string, { minute: number; n: number }>();
  private cold = new Map<string, number>();
  constructor(
    /** Per host and minute; Binance allows 2400 on fapi. Half leaves room for anything else on the IP. */
    private readonly perMinute: Record<string, number> = { "fapi.binance.com": 1200, "api.binance.com": 6000 },
    private readonly now = Date.now,
  ) {}
  /**
   * `urgent` reads (just before a call, during a call) may use the whole budget. Background refreshes
   * stop at three quarters of it, so a funding minute or a market crash, when every user's account
   * changes at once, cannot use up the room a call needs.
   */
  take(host: string, weight: number, urgent = false) {
    const t = this.now();
    if (t < (this.cold.get(host) ?? 0)) throw Error("backoff");
    const minute = Math.floor(t / 60000);
    const u = this.used.get(host);
    const n = u && u.minute === minute ? u.n : 0;
    const cap = this.perMinute[host] ?? 0;
    if (n + weight > (urgent ? cap : Math.floor(cap * BACKGROUND))) throw Error(urgent ? "backoff" : "budget");
    this.used.set(host, { minute, n: n + weight });
  }
  /** The exchange's own count for this IP, from its response headers. */
  seen(host: string, total: number) {
    const t = this.now(),
      minute = Math.floor(t / 60000);
    const u = this.used.get(host);
    this.used.set(host, { minute, n: Math.max(total, u && u.minute === minute ? u.n : 0) });
  }
  cool(host: string, seconds: number) {
    this.cold.set(host, Math.max(this.cold.get(host) ?? 0, this.now() + 1000 * Math.max(60, seconds)));
  }
}
/** Share of each minute's budget that background refreshes may use. */
export const BACKGROUND = 0.75;
const shared = new Weights();
/** With the user stream up and quiet, the position is re-read this often; any account event re-reads it at once. */
export const SLOW = 30000;
const stream = "wss://fstream.binance.com";
/** There is intentionally no generic authenticated proxy, order endpoint or writable client. */
export class Binance implements Feed {
  private running = false;
  private generation = 0;
  private dirty = 0;
  private cache?: { o: Observation; at: number; version: number };
  private allowedUntil = 0;
  private mark?: { value: number; at: number };
  private sockets: WebSocket[] = [];
  private timers: NodeJS.Timeout[] = [];
  private wake = () => {};
  constructor(
    private readonly keys: Key,
    private readonly http = fetch,
    private readonly connectSocket = (path: string) =>
      new WebSocket(stream + path, { handshakeTimeout: 6000, maxPayload: 1 << 20 }),
    private readonly weights = shared,
  ) {}
  private async request(url: string, method: "GET" | "POST" | "PUT", weight = 1, urgent = false) {
    const host = new URL(url).host;
    this.weights.take(host, weight, urgent);
    const r = await this.http(url, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(2600),
      headers: { "X-MBX-APIKEY": this.keys.key },
    });
    const used = Number(r.headers.get("x-mbx-used-weight-1m") ?? r.headers.get("x-sapi-used-ip-weight-1m"));
    if (used > 0) this.weights.seen(host, used);
    if (!r.ok) {
      if ([429, 418].includes(r.status)) this.weights.cool(host, Number(r.headers.get("retry-after")) || 0);
      throw Error("exchange");
    }
    return r.json() as Promise<unknown>;
  }
  private get(route: Route, extra: Record<string, string> = {}, urgent = false, paid = false) {
    const q = new URLSearchParams();
    if (route.endsWith("Risk") || route.endsWith("symbolConfig") || route.endsWith("userTrades"))
      q.set("symbol", "BTCUSDT");
    for (const [k, v] of Object.entries(extra)) q.set(k, v);
    q.set("recvWindow", "5000");
    q.set("timestamp", String(Date.now()));
    const sig = createHmac("sha256", this.keys.secret).update(q.toString()).digest("hex");
    const base = route.startsWith("/sapi") ? "https://api.binance.com" : fapi;
    return this.request(base + route + "?" + q + "&signature=" + sig, "GET", paid ? 0 : WEIGHT[route], urgent);
  }
  private async permission(force: boolean) {
    if (!force && Date.now() < this.allowedUntil) return true;
    this.allowedUntil = 0;
    const r = await this.get("/sapi/v1/account/apiRestrictions");
    if (!readOnly(r)) return false;
    // A key vetted with an IP lock stays locked: removing the lock later stops the watch, not just signup.
    if (this.keys.ip && !(row(r) && r.ipRestrict === true)) return false;
    this.allowedUntil = Date.now() + 60000;
    return true;
  }
  private async snapshot(at: number, urgent = false) {
    // All three requests or none: a half-taken snapshot would spend budget and still fail.
    const routes = ["/fapi/v1/accountConfig", "/fapi/v1/symbolConfig", "/fapi/v3/positionRisk"] as const;
    this.weights.take(
      new URL(fapi).host,
      routes.reduce((n, r) => n + WEIGHT[r], 0),
      urgent,
    );
    const [a, s, p] = await Promise.all(routes.map((r) => this.get(r, {}, urgent, true)));
    return position(a, s, p, at);
  }
  /** Asks Binance what this key may do. True only for read-only; throws when Binance cannot be reached. */
  async readOnlyKey() {
    return this.permission(true);
  }
  /**
   * The check a key passes before it is saved: read-only (throws "binance"), and unless `anyIp`, usable only
   * from allowlisted IPs (throws "binance_ip"), so a leaked copy is useless from anywhere else.
   */
  async vet(anyIp = false) {
    const r = await this.get("/sapi/v1/account/apiRestrictions");
    if (!readOnly(r)) throw Error("binance");
    if (!anyIp && !(row(r) && r.ipRestrict === true)) throw Error("binance_ip");
  }
  async inspect(): Promise<Observation> {
    try {
      if (!(await this.permission(true))) return "unsupported";
      return await this.snapshot(Date.now(), true);
    } catch {
      return "unavailable";
    }
  }
  /**
   * Read-only: the user's BTCUSDT fills in 7-day windows (the exchange's limit), paged past 1000 fills a
   * window, as closed trades. A position already open when the 30 days begin is left out, worked back from
   * the size held now (see roundTrips).
   */
  private tradesCache?: { at: number; days: number; v: ClosedTrade[] };
  async trades(days = 30): Promise<ClosedTrade[] | "unsupported" | "unavailable"> {
    const c = this.tradesCache;
    if (c && c.days === days && Date.now() - c.at < 5 * 60000) return c.v;
    try {
      if (!(await this.permission(false))) return "unsupported";
      // The size held now, read before the fills (which end at this moment): roundTrips works back from
      // it to the position at the window's start, so a position opened earlier is never counted as a trade.
      const end = Date.now(),
        fills: Fill[] = [];
      const risk = await this.get("/fapi/v3/positionRisk");
      if (!Array.isArray(risk)) return "unavailable";
      let held = 0;
      for (const p of risk)
        if (row(p) && p.symbol === "BTCUSDT") {
          const n = Number(p.positionAmt);
          if (!Number.isFinite(n)) return "unavailable";
          held += n;
        }
      const seen = new Set<string>();
      for (let from = end - days * 86400000; from < end; from += 7 * 86400000) {
        const to = Math.min(end, from + 7 * 86400000 - 1);
        // A window holds at most 1000 fills per answer: a full answer is read again from its last fill's
        // time (that millisecond again, deduplicated by fill id) until a short answer comes back.
        let since = from;
        for (let page = 0; ; page++) {
          if (page >= MAX_PAGES) return "unavailable";
          const rows = await this.get("/fapi/v1/userTrades", {
            startTime: String(since),
            endTime: String(to),
            limit: String(PAGE),
          });
          const parsed = fillsFrom(rows);
          if (!parsed) return "unavailable";
          for (const f of parsed) {
            const k = f.id !== undefined ? "#" + f.id : [f.time, f.side, f.price, f.qty, f.realizedPnl].join("|");
            if (!seen.has(k)) (seen.add(k), fills.push(f));
          }
          if (parsed.length < PAGE) break;
          const last = Math.max(...parsed.map((f) => f.time));
          since = last > since ? last : last + 1;
        }
      }
      const v = roundTrips(fills, { BTCUSDT: held });
      this.tradesCache = { at: Date.now(), days, v };
      return v;
    } catch {
      return "unavailable";
    }
  }
  start(wake: () => void) {
    if (this.running) return;
    this.wake = wake;
    this.running = true;
    void this.connect(++this.generation);
  }
  stop() {
    this.running = false;
    this.generation++;
    this.reset();
    this.allowedUntil = 0;
  }
  private reset() {
    this.cache = this.mark = undefined;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    for (const s of this.sockets) s.terminate();
    this.sockets = [];
  }
  private async connect(gen: number) {
    const current = () => this.running && this.generation === gen;
    const reconnect = () => {
      if (!current()) return;
      const next = ++this.generation;
      this.reset();
      this.wake();
      this.timers.push(setTimeout(() => void this.connect(next), 5000));
    };
    try {
      if (!current()) return;
      if (!(await this.permission(false))) throw Error("permissions");
      if (!current()) return;
      const lease = await this.request(fapi + "/fapi/v1/listenKey", "POST");
      if (!current()) return;
      if (!row(lease) || typeof lease.listenKey !== "string" || !lease.listenKey) throw Error("stream");
      const listenKey = lease.listenKey;
      const open = (path: string, market: boolean) => {
        const ws = this.connectSocket(path);
        this.sockets.push(ws);
        ws.on("close", reconnect);
        ws.on("error", reconnect);
        let pong = Date.now();
        ws.on("pong", () => {
          pong = Date.now();
        });
        this.timers.push(
          setInterval(() => {
            if (Date.now() - pong > 45000 || (market && Date.now() - (this.mark?.at ?? 0) > FRESH)) reconnect();
            else if (ws.readyState === WebSocket.OPEN) ws.ping();
          }, 15000),
        );
        ws.on("message", (raw) => {
          if (!current()) return;
          try {
            const e = JSON.parse(raw.toString());
            if (market) {
              if (
                e.e !== "markPriceUpdate" ||
                e.s !== "BTCUSDT" ||
                !(Number(e.p) > 0) ||
                !Number.isFinite(+e.p) ||
                !Number.isSafeInteger(e.E) ||
                e.E > Date.now() + 1000 ||
                e.E <= (this.mark?.at ?? 0)
              )
                return;
              const first = !this.mark;
              this.mark = { value: +e.p, at: Math.min(Date.now(), e.E) };
              if (first) this.wake();
            } else if (e.e === "listenKeyExpired") reconnect();
            else if (["ACCOUNT_UPDATE", "ACCOUNT_CONFIG_UPDATE", "MARGIN_CALL", "ORDER_TRADE_UPDATE"].includes(e.e)) {
              this.dirty++;
              this.wake();
            }
          } catch {
            reconnect();
          }
        });
      };
      open("/market/ws/btcusdt@markPrice@1s", true);
      open("/private/ws/" + encodeURIComponent(listenKey), false);
      this.timers.push(
        setInterval(() => {
          void this.request(fapi + "/fapi/v1/listenKey", "PUT")
            .then((x) => {
              if (!row(x) || (x.listenKey && x.listenKey !== listenKey)) reconnect();
            })
            .catch(reconnect);
        }, 25 * 60000),
      );
    } catch {
      reconnect();
    }
  }
  private ready() {
    return (
      this.running &&
      this.sockets.length === 2 &&
      this.sockets.every((w) => w.readyState === WebSocket.OPEN) &&
      this.mark &&
      Date.now() - this.mark.at <= FRESH
    );
  }
  async read(force = false): Promise<Observation> {
    const generation = this.generation;
    try {
      if (!this.ready()) return "unavailable";
      if (!(await this.permission(force))) return "unsupported";
      const at = Date.now(),
        version = this.dirty;
      let late = SLOW;
      // An account event (fill, margin, funding) means the last snapshot's liquidation price may be wrong:
      // that refresh is as urgent as a pre-call read and may use the whole budget.
      const changed = !!this.cache && this.cache.version !== version,
        urgent = force || changed;
      if (urgent || !this.cache || at - this.cache.at >= SLOW) {
        let fresh: Observation | undefined;
        try {
          fresh = await this.snapshot(at, urgent);
        } catch (e) {
          // The server's share of the minute is used up by other users' background refreshes. This
          // one waits its turn: the last snapshot stays usable with the live mark for up to a minute.
          // An urgent read (before a call, on a call, after an account event) never gets here.
          if (urgent || (e as Error).message !== "budget" || !this.cache || at - this.cache.at >= 2 * SLOW) throw e;
          late = 2 * SLOW;
        }
        if (generation !== this.generation || !this.ready()) return "unavailable";
        if (fresh !== undefined) {
          if (version !== this.dirty) return "unavailable";
          this.cache = { o: fresh, at, version };
        }
      }
      const o = this.cache!.o,
        m = this.mark;
      if (!m || !this.ready() || generation !== this.generation || Date.now() - this.cache!.at > late)
        return "unavailable";
      if (typeof o === "string") return o;
      // A pre-dial or on-call read uses both prices from the same new REST snapshot. Otherwise the
      // live mark goes with the last snapshot: an isolated position's liquidation price moves only
      // when its size or margin does, and each such change (fills, funding, margin) arrives on the
      // user stream and marks the snapshot stale. Both sockets are checked open just above.
      return force || m.at <= o.at ? o : { ...o, mark: m.value, at: m.at };
    } catch (e) {
      if ((e as Error).message !== "budget") this.cache = undefined;
      return "unavailable";
    }
  }
}
