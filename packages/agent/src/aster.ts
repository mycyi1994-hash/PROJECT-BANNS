import { roundTrips, type ClosedTrade, type Fill } from "./habits";

/**
 * Perpetual futures on Aster, TESTNET ONLY: play money, real exchange. It runs wherever the keys are, which
 * is the user's own device. Two keys: the wallet's, which only signs who may act for it, and an agent key that
 * places orders. The agent is approved for perpetuals and nothing else; it cannot withdraw.
 * https://github.com/asterdex/api-docs (V3)
 */
const API = "https://fapi.asterdex-testnet.com";
const FAUCET = "https://www.asterdex-testnet.com/bapi/futures/v1/public/future/faucet/";
const CHAIN = 714,
  ZERO = "0x0000000000000000000000000000000000000000" as const;
export const COINS = ["BTC", "ETH", "SOL", "BNB"] as const;
export type Coin = (typeof COINS)[number];
export const MAX_LEVERAGE = 20;
const FEE = 0.0004;

/** What a viem account is, as far as this needs one. */
export type Signer = { address: `0x${string}`; signTypedData(data: any): Promise<`0x${string}`> };
export type Holding = {
  coin: Coin;
  side: "long" | "short";
  size: number;
  entry: number;
  mark: number;
  leverage: number;
  pnl: number;
  /** What was put in. In isolated margin it is the most this position can lose, before fees. */
  margin: number;
  liquidation?: number;
  stop?: number;
};
export type Account = { equity: number; free: number; today: number; holdings: Holding[] };
export type Order = { coin: Coin; side: "long" | "short"; usd: number; leverage: number; stop: number };
export type Rule = { step: number; tick: number; least: number };

/** The exchange's own words for a refusal, with its code. */
export class AsterError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

const places = (step: number) => (String(step).split(".")[1] ?? "").length;
/** Down to a whole number of steps, written without floating-point dust. */
export const floorTo = (n: number, step: number) => (Math.floor(n / step + 1e-9) * step).toFixed(places(step));
const nearTo = (n: number, step: number) => (Math.round(n / step) * step).toFixed(places(step));

/** What an order would really be: the size the exchange accepts, and what is lost if the stop is hit. */
export function plan(o: Order, price: number, rule: Rule) {
  const size = Number(floorTo((o.usd * o.leverage) / price, rule.step));
  const notional = size * price;
  const right = o.side === "long" ? o.stop < price : o.stop > price;
  // With the fee both ways.
  const loss = Math.min(notional / o.leverage, size * Math.abs(price - o.stop)) + notional * 2 * FEE;
  // Past nine tenths of the way to losing the whole margin, the exchange would close it before the stop does.
  const reach = Math.abs(price - o.stop) / price < 0.9 / o.leverage;
  const problem = notional < rule.least || !size ? "small" : !right ? "side" : !reach ? "far" : undefined;
  return { size, notional, loss, problem } as const;
}

const inDollars = (asset: string, aster: number) => (asset === "USDT" ? 1 : asset === "ASTER" ? aster : 0);

const message = (msg: string, chainId: number) => ({
  domain: { name: "AsterSignTransaction", version: "1", chainId, verifyingContract: ZERO },
  types: { Message: [{ name: "msg", type: "string" }] },
  primaryType: "Message" as const,
  message: { msg },
});
const form = { "Content-Type": "application/x-www-form-urlencoded" };

export class Aster {
  private drift?: number;
  private last = 0;
  private rules?: Promise<Map<string, Rule>>;
  constructor(private o: { wallet: Signer; agent: Signer; fetcher?: typeof fetch; now?: () => number }) {}
  private get fetch() {
    return this.o.fetcher ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  }
  private async read(r: Response) {
    const text = await r.text();
    let body: any;
    try {
      body = JSON.parse(text);
    } catch {
      throw new AsterError(r.status, "unreadable");
    }
    if (!r.ok || (typeof body?.code === "number" && body.code < 0))
      throw new AsterError(Number(body?.code ?? r.status), String(body?.msg ?? "refused"));
    return body;
  }
  /** Microseconds on the exchange's clock, never the same twice: the device's own may be off. */
  private async nonce() {
    const now = this.o.now ?? Date.now;
    if (this.drift === undefined) {
      const { serverTime } = await this.read(
        await this.fetch(API + "/fapi/v3/time", { signal: AbortSignal.timeout(8000) }),
      );
      this.drift = Number(serverTime) - now();
    }
    return (this.last = Math.max(this.last + 1, Math.round((now() + this.drift) * 1000)));
  }
  private async call(method: "GET" | "POST" | "DELETE", path: string, params: Record<string, string | number> = {}) {
    const q = new URLSearchParams();
    const all = { ...params, asterChain: "Testnet", user: this.o.wallet.address, signer: this.o.agent.address };
    for (const [k, v] of Object.entries(all)) q.set(k, String(v));
    q.set("nonce", String(await this.nonce()));
    const signed = [...q].map(([k, v]) => k + "=" + v).join("&");
    q.set("signature", await this.o.agent.signTypedData(message(signed, CHAIN)));
    const get = method === "GET";
    return this.read(
      await this.fetch(API + path + (get ? "?" + q : ""), {
        method,
        headers: form,
        signal: AbortSignal.timeout(15_000),
        ...(get ? {} : { body: q.toString() }),
      }),
    );
  }

  /**
   * The test exchange cuts itself off after three seconds, often enough that one try is not enough. An answer
   * that never came is not a no: look whether it was done, and only then ask again.
   */
  private async sure<T>(act: () => Promise<T>, done: () => Promise<T | undefined>, tries = 4): Promise<T> {
    for (let i = 1; ; i++) {
      try {
        return await act();
      } catch (e) {
        if (e instanceof AsterError && (e.code < 0 || !e.code)) throw e;
        const found = await done().catch(() => undefined);
        if (found !== undefined) return found;
        if (i >= tries) throw e;
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }

  /** One signature from the wallet: opens the account and lets the agent key trade perpetuals. Nothing more. */
  async register(days = 90): Promise<true> {
    const mine = this.o.agent.address.toLowerCase();
    return this.sure(
      () => this.approve(days),
      async () => {
        const rows = await this.call("GET", "/fapi/v3/agent");
        return rows.some((x: any) => String(x.agentAddress).toLowerCase() === mine) || undefined;
      },
    );
  }
  private async approve(days: number): Promise<true> {
    const nonce = await this.nonce();
    const p = {
      user: this.o.wallet.address,
      nonce,
      agentName: "banns",
      agentAddress: this.o.agent.address,
      expired: Math.round(nonce / 1000) + days * 86400_000,
      signatureChainId: 56,
      canSpotTrade: false,
      canPerpTrade: true,
      canWithdraw: false,
      ipWhitelist: "",
    };
    const text = Object.entries(p)
      .map(([k, v]) => k + "=" + v)
      .join("&");
    const body = new URLSearchParams(Object.entries(p).map(([k, v]) => [k, String(v)]));
    body.set("signature", await this.o.wallet.signTypedData(message(text, 56)));
    const r = await this.fetch(API + "/fapi/v3/registerAndApproveAgent", {
      method: "POST",
      headers: form,
      body,
      signal: AbortSignal.timeout(20_000),
    });
    await this.read(r);
    return true;
  }
  /** Aster's own testnet faucet, once an hour for each wallet. Returns the play dollars that came. */
  async claim(): Promise<number> {
    let asked = 0;
    return this.sure(
      () => this.ask((n) => (asked = n)),
      // Asked for and no longer on offer: it is on its way.
      async () => ((await this.onOffer())("USDT") === 0 && asked ? asked : undefined),
    );
  }
  private async onOffer() {
    const r = await this.fetch(FAUCET + "info?address=" + this.o.wallet.address, {
      signal: AbortSignal.timeout(15_000),
    });
    const { data } = await this.read(r);
    if (!data?.enable) throw new AsterError(0, "faucet closed");
    return (a: string) => Number(data.claimInfoList.find((x: any) => x.asset === a)?.maxAvailable ?? 0);
  }
  private async ask(asking: (usdt: number) => void) {
    const can = await this.onOffer();
    const usdt = can("USDT"),
      aster = can("ASTER");
    if (!usdt) throw new AsterError(0, "wait");
    asking(usdt);
    const nonce = Math.round((await this.nonce()) / 1000);
    const signature = await this.o.wallet.signTypedData({
      domain: { name: "Aster", version: "1", chainId: 97, verifyingContract: ZERO },
      types: {
        ClaimTestnetToken: [
          { name: "AsterChain", type: "string" },
          { name: "AsterAmount", type: "string" },
          { name: "USDTAmount", type: "string" },
          { name: "Nonce", type: "uint256" },
        ],
      },
      primaryType: "ClaimTestnetToken",
      message: { AsterChain: "Testnet", AsterAmount: String(aster), USDTAmount: String(usdt), Nonce: BigInt(nonce) },
    });
    const r = await this.fetch(FAUCET + "claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: this.o.wallet.address, nonce, signatureChainId: 97, signature }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = await this.read(r);
    if (!body.success) throw new AsterError(Number(body.code) || 0, "faucet refused");
    return usdt;
  }

  rule(coin: Coin): Promise<Rule> {
    this.rules ??= this.fetch(API + "/fapi/v3/exchangeInfo", { signal: AbortSignal.timeout(15_000) })
      .then((r) => this.read(r))
      .then((d) => {
        const f = (s: any, t: string) => s.filters.find((x: any) => x.filterType === t);
        return new Map<string, Rule>(
          d.symbols.map((s: any) => [
            s.symbol,
            {
              step: Number(f(s, "MARKET_LOT_SIZE")?.stepSize ?? f(s, "LOT_SIZE").stepSize),
              tick: Number(f(s, "PRICE_FILTER").tickSize),
              least: Number(f(s, "MIN_NOTIONAL")?.notional ?? 5),
            },
          ]),
        );
      });
    this.rules.catch(() => (this.rules = undefined));
    return this.rules.then((m) => {
      const r = m.get(coin + "USDT");
      if (!r) throw new AsterError(0, "market");
      return r;
    });
  }

  /** The exchange takes its fee in ASTER when there is some: its price, to count the fee in dollars. */
  private async feeCoin() {
    const r = await this.fetch(API + "/fapi/v3/premiumIndex?symbol=ASTERUSDT", { signal: AbortSignal.timeout(8000) });
    return Number((await this.read(r)).markPrice) || 0;
  }

  async account(): Promise<Account> {
    const midnight = new Date((this.o.now ?? Date.now)());
    midnight.setHours(0, 0, 0, 0);
    const [a, positions, orders, income, aster] = await Promise.all([
      this.call("GET", "/fapi/v3/account"),
      this.call("GET", "/fapi/v3/positionRisk"),
      this.call("GET", "/fapi/v3/openOrders"),
      this.call("GET", "/fapi/v3/income", { startTime: midnight.getTime(), limit: 1000 }),
      this.feeCoin(),
    ]);
    const usdt = a.assets.find((x: any) => x.asset === "USDT");
    const holdings = positions.flatMap((p: any): Holding[] => {
      const amount = Number(p.positionAmt),
        coin = COINS.find((c) => c + "USDT" === p.symbol);
      if (!amount || !coin) return [];
      const stop = orders.find((x: any) => x.symbol === p.symbol && x.type === "STOP_MARKET");
      const entry = Number(p.entryPrice),
        leverage = Number(p.leverage);
      return [
        {
          coin,
          side: amount > 0 ? "long" : "short",
          size: Math.abs(amount),
          entry,
          mark: Number(p.markPrice),
          leverage,
          pnl: Number(p.unRealizedProfit),
          margin: Number(p.isolatedWallet) || (Math.abs(amount) * entry) / leverage,
          ...(Number(p.liquidationPrice) > 0 ? { liquidation: Number(p.liquidationPrice) } : {}),
          ...(stop ? { stop: Number(stop.stopPrice) } : {}),
        },
      ];
    });
    const open = holdings.reduce((n: number, h: Holding) => n + h.pnl, 0);
    const done = income
      .filter((x: any) => ["REALIZED_PNL", "COMMISSION", "FUNDING_FEE"].includes(x.incomeType))
      .reduce((n: number, x: any) => n + Number(x.income) * inDollars(x.asset, aster), 0);
    return {
      equity: Number(usdt?.marginBalance ?? 0) || Number(usdt?.walletBalance ?? 0) + open,
      free: Number(usdt?.availableBalance ?? 0),
      today: done + open,
      holdings,
    };
  }

  /**
   * Opens a position with its stop. The two belong together: when the stop is not accepted, the position is
   * closed again at once and the order fails, rather than leaving someone in a trade with no way out set.
   */
  async open(o: Order) {
    const symbol = o.coin + "USDT";
    if (!Number.isInteger(o.leverage) || o.leverage < 1 || o.leverage > MAX_LEVERAGE)
      throw new AsterError(0, "leverage");
    const [rule, mark, held] = await Promise.all([
      this.rule(o.coin),
      this.fetch(API + "/fapi/v3/premiumIndex?symbol=" + symbol).then((r) => this.read(r)),
      this.call("GET", "/fapi/v3/positionRisk", { symbol }),
    ]);
    if (held.some((p: any) => Number(p.positionAmt))) throw new AsterError(0, "held");
    const p = plan(o, Number(mark.markPrice), rule);
    if (p.problem) throw new AsterError(0, p.problem);
    // Each position stands on its own, with only the dollars behind it: a loss stops at what was put in.
    const alone = () =>
      this.call("POST", "/fapi/v3/marginType", { symbol, marginType: "ISOLATED" }).catch((e) => {
        if (!(e instanceof AsterError && e.code === -4046)) throw e; // already so
      });
    await alone().catch(async (e) => {
      if (!(e instanceof AsterError && e.code === -4168)) throw e;
      await this.call("POST", "/fapi/v3/multiAssetsMargin", { multiAssetsMargin: "false" });
      await alone();
    });
    await this.call("POST", "/fapi/v3/leverage", { symbol, leverage: o.leverage });
    // A stop left over from an earlier position would close this one at the wrong price.
    await this.call("DELETE", "/fapi/v3/allOpenOrders", { symbol });
    const long = o.side === "long";
    const done = await this.call("POST", "/fapi/v3/order", {
      symbol,
      side: long ? "BUY" : "SELL",
      type: "MARKET",
      quantity: floorTo(p.size, rule.step),
      newOrderRespType: "RESULT",
    }).catch(async (e) => {
      if (e instanceof AsterError && e.code < 0) throw e;
      // No answer does not mean no order: look, so that a position never stays without its stop.
      let now: any;
      for (let i = 0; i < 3 && !now; i++) {
        if (i) await new Promise((r) => setTimeout(r, 700));
        const rows = await this.call("GET", "/fapi/v3/positionRisk", { symbol });
        now = rows.find((x: any) => Number(x.positionAmt));
      }
      if (!now) throw e;
      return { executedQty: Math.abs(Number(now.positionAmt)), avgPrice: now.entryPrice, updateTime: now.updateTime };
    });
    if (!Number(done.executedQty)) throw new AsterError(0, "unfilled");
    try {
      await this.call("POST", "/fapi/v3/order", {
        symbol,
        side: long ? "SELL" : "BUY",
        type: "STOP_MARKET",
        stopPrice: nearTo(o.stop, rule.tick),
        closePosition: "true",
        workingType: "MARK_PRICE",
      });
    } catch (e) {
      await this.close(o.coin);
      throw new AsterError(e instanceof AsterError ? e.code : 0, "stop");
    }
    return { at: Number(done.updateTime), price: Number(done.avgPrice), size: Number(done.executedQty) };
  }

  /** Closes a position at the market and takes its stop away. */
  async close(coin: Coin) {
    const symbol = coin + "USDT";
    const rows = await this.call("GET", "/fapi/v3/positionRisk", { symbol });
    const amount = Number(rows.find((p: any) => Number(p.positionAmt))?.positionAmt ?? 0);
    if (amount)
      await this.call("POST", "/fapi/v3/order", {
        symbol,
        side: amount > 0 ? "SELL" : "BUY",
        type: "MARKET",
        quantity: floorTo(Math.abs(amount), (await this.rule(coin)).step),
        reduceOnly: "true",
        newOrderRespType: "RESULT",
      });
    await this.call("DELETE", "/fapi/v3/allOpenOrders", { symbol });
  }

  /** Finished trades, newest first, from the exchange's own fills. */
  async trades(): Promise<ClosedTrade[]> {
    const [aster, positions, ...lists] = await Promise.all([
      this.feeCoin(),
      this.call("GET", "/fapi/v3/positionRisk"),
      ...COINS.map((c) => this.call("GET", "/fapi/v3/userTrades", { symbol: c + "USDT", limit: 500 })),
    ]);
    const held = Object.fromEntries(COINS.map((c) => [c + "USDT", 0]));
    for (const p of positions) held[p.symbol] = Number(p.positionAmt);
    const fills = lists.flat().map(
      (x: any): Fill => ({
        symbol: x.symbol,
        side: x.side,
        price: Number(x.price),
        qty: Number(x.qty),
        realizedPnl: Number(x.realizedPnl),
        commission: Number(x.commission) * inDollars(x.commissionAsset, aster),
        time: Number(x.time),
        id: Number(x.id),
      }),
    );
    fills.sort((a, b) => a.time - b.time || (a.id ?? 0) - (b.id ?? 0));
    return roundTrips(fills, held).sort((a, b) => b.closedAt - a.closedAt);
  }
}

/** Public prices, for the line Banns sits on. */
export async function closes(coin: Coin, interval = "15m", limit = 97, fetcher: typeof fetch = fetch) {
  const r = await fetcher(`${API}/fapi/v3/klines?symbol=${coin}USDT&interval=${interval}&limit=${limit}`, {
    signal: AbortSignal.timeout(8000),
    credentials: "omit",
  });
  const rows = await r.json();
  if (!r.ok || !Array.isArray(rows) || rows.length < 2) throw new AsterError(r.status, "prices");
  const out = rows.map((k: unknown[]) => Number(k[4]));
  if (!out.every((n) => Number.isFinite(n) && n > 0)) throw new AsterError(0, "prices");
  return out;
}
export const markStream = (coin: Coin) =>
  `wss://fstream.asterdex-testnet.com/ws/${coin.toLowerCase()}usdt@markPrice@1s`;
export const markPrice = async (coin: Coin, fetcher: typeof fetch = fetch) =>
  Number(
    (await (await fetcher(`${API}/fapi/v3/premiumIndex?symbol=${coin}USDT`, { credentials: "omit" })).json()).markPrice,
  );
