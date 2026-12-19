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
    } as Fill;
    if (![f.price, f.qty, f.realizedPnl, f.commission].every(Number.isFinite)) return undefined;
    out.push(f);
  }
  return out;
}

type Key = { key: string; secret: string };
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
  take(host: string, weight: number) {
    const t = this.now();
    if (t < (this.cold.get(host) ?? 0)) throw Error("backoff");
    const minute = Math.floor(t / 60000);
    const u = this.used.get(host);
    const n = u && u.minute === minute ? u.n : 0;
    if (n + weight > (this.perMinute[host] ?? 0)) throw Error("backoff");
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
  private async request(url: string, method: "GET" | "POST" | "PUT", weight = 1) {
    const host = new URL(url).host;
    this.weights.take(host, weight);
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
  private get(route: Route, extra: Record<string, string> = {}) {
    const q = new URLSearchParams();
    if (route.endsWith("Risk") || route.endsWith("symbolConfig") || route.endsWith("userTrades"))
      q.set("symbol", "BTCUSDT");
    for (const [k, v] of Object.entries(extra)) q.set(k, v);
    q.set("recvWindow", "5000");
    q.set("timestamp", String(Date.now()));
    const sig = createHmac("sha256", this.keys.secret).update(q.toString()).digest("hex");
    const base = route.startsWith("/sapi") ? "https://api.binance.com" : fapi;
    return this.request(base + route + "?" + q + "&signature=" + sig, "GET", WEIGHT[route]);
  }
  private async permission(force: boolean) {
    if (!force && Date.now() < this.allowedUntil) return true;
    this.allowedUntil = 0;
    if (!readOnly(await this.get("/sapi/v1/account/apiRestrictions"))) return false;
    this.allowedUntil = Date.now() + 60000;
    return true;
  }
  private async snapshot(at: number) {
    const [a, s, p] = await Promise.all([
      this.get("/fapi/v1/accountConfig"),
      this.get("/fapi/v1/symbolConfig"),
      this.get("/fapi/v3/positionRisk"),
    ]);
    return position(a, s, p, at);
  }
  /** Asks Binance what this key may do. True only for read-only; throws when Binance cannot be reached. */
  async readOnlyKey() {
    return this.permission(true);
  }
  async inspect(): Promise<Observation> {
    try {
      if (!(await this.permission(true))) return "unsupported";
      return await this.snapshot(Date.now());
    } catch {
      return "unavailable";
    }
  }
  /** Read-only: the user's BTCUSDT fills in 7-day windows (the exchange's limit), as closed trades. */
  private tradesCache?: { at: number; days: number; v: ClosedTrade[] };
  async trades(days = 30): Promise<ClosedTrade[] | "unsupported" | "unavailable"> {
    const c = this.tradesCache;
    if (c && c.days === days && Date.now() - c.at < 5 * 60000) return c.v;
    try {
      if (!(await this.permission(false))) return "unsupported";
      const end = Date.now(),
        fills: Fill[] = [];
      for (let from = end - days * 86400000; from < end; from += 7 * 86400000) {
        const rows = await this.get("/fapi/v1/userTrades", {
          startTime: String(from),
          endTime: String(Math.min(end, from + 7 * 86400000 - 1)),
          limit: "1000",
        });
        const parsed = fillsFrom(rows);
        if (!parsed) return "unavailable";
        fills.push(...parsed);
      }
      const v = roundTrips(fills);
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
      if (force || !this.cache || this.cache.version !== version || at - this.cache.at >= SLOW) {
        const fresh = await this.snapshot(at);
        if (generation !== this.generation || version !== this.dirty || !this.ready()) return "unavailable";
        this.cache = { o: fresh, at, version };
      }
      const o = this.cache.o,
        m = this.mark;
      if (!m || !this.ready() || generation !== this.generation || Date.now() - this.cache.at > SLOW)
        return "unavailable";
      if (typeof o === "string") return o;
      // A pre-dial or on-call read uses both prices from the same new REST snapshot. Otherwise the
      // live mark goes with the last snapshot: an isolated position's liquidation price moves only
      // when its size or margin does, and each such change (fills, funding, margin) arrives on the
      // user stream and marks the snapshot stale. Both sockets are checked open just above.
      return force || m.at <= o.at ? o : { ...o, mark: m.value, at: m.at };
    } catch {
      this.cache = undefined;
      return "unavailable";
    }
  }
}
