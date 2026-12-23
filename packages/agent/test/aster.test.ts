import { test } from "node:test";
import assert from "node:assert/strict";
import { recoverTypedDataAddress } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { Aster, AsterError, floorTo, plan } from "../src/aster";

const wallet = privateKeyToAccount(generatePrivateKey()),
  agent = privateKeyToAccount(generatePrivateKey());
const typed = (msg: string, chainId: number) => ({
  domain: {
    name: "AsterSignTransaction",
    version: "1",
    chainId,
    verifyingContract: "0x0000000000000000000000000000000000000000" as const,
  },
  types: { Message: [{ name: "msg", type: "string" }] } as const,
  primaryType: "Message" as const,
  message: { msg },
});

/** The exchange, as far as an order sees it. */
function exchange(over: { stop?: object; held?: number; lost?: boolean } = {}) {
  const seen: { method: string; path: string; q: URLSearchParams }[] = [];
  let position = over.held ?? 0;
  const fetcher = (async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    assert.match(u.hostname, /testnet/, "nothing here ever reaches the real market");
    const q = new URLSearchParams(init.body ? String(init.body) : u.search);
    seen.push({ method: init.method ?? "GET", path: u.pathname, q });
    const ok = (x: unknown, status = 200) => Response.json(x, { status });
    if (u.pathname.endsWith("/time")) return ok({ serverTime: Date.now() });
    if (u.pathname.endsWith("/exchangeInfo"))
      return ok({
        symbols: [
          {
            symbol: "BTCUSDT",
            filters: [
              { filterType: "LOT_SIZE", stepSize: "0.001" },
              { filterType: "PRICE_FILTER", tickSize: "0.10" },
              { filterType: "MIN_NOTIONAL", notional: "5" },
            ],
          },
        ],
      });
    if (u.pathname.endsWith("/premiumIndex")) return ok({ markPrice: "50000" });
    if (u.pathname.endsWith("/positionRisk")) return ok([{ symbol: "BTCUSDT", positionAmt: String(position) }]);
    if (u.pathname.endsWith("/marginType")) return ok({ code: -4046, msg: "No need to change margin type." }, 400);
    if (u.pathname.endsWith("/order")) {
      if (q.get("type") === "STOP_MARKET" && over.stop) return ok(over.stop, 400);
      if (q.get("type") === "MARKET") position += (q.get("side") === "BUY" ? 1 : -1) * Number(q.get("quantity"));
      if (over.lost && q.get("type") === "MARKET") throw new TypeError("network");
      return ok({ executedQty: q.get("quantity"), avgPrice: "50001", updateTime: 7 });
    }
    return ok({ code: 200 });
  }) as typeof fetch;
  return { fetcher, seen, position: () => position };
}
const order = { coin: "BTC", side: "long", usd: 200, leverage: 3, stop: 48000 } as const;

test("an order is sized to what the exchange takes, and says what is lost at the stop", () => {
  const rule = { step: 0.001, tick: 0.1, least: 5 };
  const p = plan(order, 50000, rule);
  assert.deepEqual([p.size, p.problem], [0.012, undefined]);
  assert.equal(p.loss.toFixed(2), "24.48", "the way to the stop, and the fee both ways");
  assert.equal(plan({ ...order, usd: 1, leverage: 1 }, 50000, rule).problem, "small");
  assert.equal(plan({ ...order, stop: 51000 }, 50000, rule).problem, "side");
  assert.equal(plan({ ...order, side: "short", stop: 51000 }, 50000, rule).problem, undefined);
  assert.equal(
    plan({ ...order, leverage: 20, stop: 47000 }, 50000, rule).problem,
    "far",
    "it would be liquidated first",
  );
  assert.equal(floorTo(0.3, 0.1), "0.3");
  assert.equal(floorTo(0.0129999, 0.001), "0.012");
});

test("a position opens with its stop, every request signed by the agent and nothing else", async () => {
  const x = exchange();
  const done = await new Aster({ wallet, agent, fetcher: x.fetcher }).open(order);
  assert.deepEqual(done, { at: 7, price: 50001, size: 0.012 });
  const orders = x.seen.filter((s) => s.path.endsWith("/order")).map((s) => s.q);
  assert.deepEqual(
    orders.map((q) => [q.get("side"), q.get("type"), q.get("quantity"), q.get("stopPrice"), q.get("closePosition")]),
    [
      ["BUY", "MARKET", "0.012", null, null],
      ["SELL", "STOP_MARKET", null, "48000.0", "true"],
    ],
  );
  const nonces = x.seen.filter((s) => s.q.has("signature")).map((s) => s.q.get("nonce"));
  assert.equal(new Set(nonces).size, nonces.length, "no request can be sent twice");
  for (const { q } of x.seen.filter((s) => s.q.has("signature"))) {
    const signature = q.get("signature") as `0x${string}`;
    q.delete("signature");
    const msg = [...q].map(([k, v]) => k + "=" + v).join("&");
    assert.equal(await recoverTypedDataAddress({ ...typed(msg, 714), signature }), agent.address);
  }
});

test("without a stop there is no position: it is closed again", async () => {
  const x = exchange({ stop: { code: -2021, msg: "Order would immediately trigger." } });
  await assert.rejects(
    new Aster({ wallet, agent, fetcher: x.fetcher }).open(order),
    (e: AsterError) => e.message === "stop",
  );
  assert.equal(x.position(), 0);
  const held = exchange({ held: 0.01 });
  await assert.rejects(new Aster({ wallet, agent, fetcher: held.fetcher }).open(order), /held/);
  assert.equal(held.position(), 0.01);
});

test("an order whose answer was lost still gets its stop", async () => {
  const x = exchange({ lost: true });
  assert.equal((await new Aster({ wallet, agent, fetcher: x.fetcher }).open(order)).size, 0.012);
  assert.equal(x.seen.at(-1)!.q.get("type"), "STOP_MARKET");
});

test("an exchange that cuts itself off is asked again, and never twice for what it already did", async () => {
  let tries = 0,
    known = false;
  const x = exchange();
  const flaky = (after: number, silently: boolean) =>
    (async (url: string, init: RequestInit = {}) => {
      if (url.includes("registerAndApprove") && ++tries <= after) {
        known = silently;
        return Response.json({ msg: "The request has timed out." }, { status: 400 });
      }
      if (url.includes("/v3/agent")) return Response.json(known ? [{ agentAddress: agent.address }] : []);
      return x.fetcher(url, init);
    }) as typeof fetch;
  await new Aster({ wallet, agent, fetcher: flaky(2, false) }).register();
  assert.equal(tries, 3);
  tries = 0;
  await new Aster({ wallet, agent, fetcher: flaky(9, true) }).register();
  assert.equal(tries, 1, "it had been done after all");
});

test("the wallet signs one thing: that the agent may trade, and may not withdraw", async () => {
  const x = exchange();
  await new Aster({ wallet, agent, fetcher: x.fetcher }).register();
  const q = x.seen.at(-1)!.q;
  assert.deepEqual([q.get("canPerpTrade"), q.get("canSpotTrade"), q.get("canWithdraw")], ["true", "false", "false"]);
  const signature = q.get("signature") as `0x${string}`;
  q.delete("signature");
  const msg = [...q].map(([k, v]) => k + "=" + v).join("&");
  assert.equal(await recoverTypedDataAddress({ ...typed(msg, 56), signature }), wallet.address);
});
