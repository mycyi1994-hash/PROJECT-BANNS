import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { WebSocket } from "ws";
import { BACKGROUND, Binance, Weights } from "../src/exchange";

test("background refreshes stop at three quarters of the minute; urgent reads may use the rest", () => {
  const w = new Weights({ "fapi.binance.com": 20 }, () => 0);
  assert.equal(BACKGROUND, 0.75);
  w.take("fapi.binance.com", 15);
  assert.throws(() => w.take("fapi.binance.com", 5), /budget/);
  w.take("fapi.binance.com", 5, true);
  assert.throws(() => w.take("fapi.binance.com", 1, true), /backoff/);
});

/** A socket that is open at once and lets the test push messages. */
class Fake extends EventEmitter {
  readyState = WebSocket.OPEN;
  ping() {}
  terminate() {}
}
const readOnly = {
  enableReading: true,
  enableWithdrawals: false,
  enableInternalTransfer: false,
  enableMargin: false,
  enableFutures: false,
  permitsUniversalTransfer: false,
  enableVanillaOptions: false,
  enableSpotAndMarginTrading: false,
};

test("on a crowded minute an account event still refreshes the liquidation price; so does a forced read", async () => {
  let liq = 94000,
    reads = 0;
  const http: typeof fetch = async (input) => {
    switch (new URL(String(input)).pathname) {
      case "/sapi/v1/account/apiRestrictions":
        return Response.json(readOnly);
      case "/fapi/v1/listenKey":
        return Response.json({ listenKey: "k" });
      case "/fapi/v1/accountConfig":
        return Response.json({ multiAssetsMargin: false, dualSidePosition: false });
      case "/fapi/v1/symbolConfig":
        return Response.json([{ symbol: "BTCUSDT", marginType: "ISOLATED" }]);
      case "/fapi/v3/positionRisk":
        reads++;
        return Response.json([
          {
            symbol: "BTCUSDT",
            positionSide: "BOTH",
            positionAmt: "0.1",
            liquidationPrice: String(liq),
            markPrice: "100000",
          },
        ]);
      default:
        throw Error("path");
    }
  };
  const sockets: Record<string, Fake> = {};
  // Room for one background snapshot (15 of 20) and one urgent one.
  const weights = new Weights({ "fapi.binance.com": 31, "api.binance.com": 100 });
  const feed = new Binance({ key: "k", secret: "s" }, http, (path) => (sockets[path] = new Fake()) as never, weights);
  const mark = () =>
    sockets["/market/ws/btcusdt@markPrice@1s"].emit(
      "message",
      Buffer.from(JSON.stringify({ e: "markPriceUpdate", s: "BTCUSDT", E: Date.now(), p: "99000" })),
    );
  try {
    feed.start(() => {});
    for (let i = 0; i < 50 && Object.keys(sockets).length < 2; i++) await new Promise((r) => setTimeout(r, 5));
    mark();
    const first = await feed.read(false);
    assert(typeof first === "object" && first.liq === 94000);
    assert.equal(reads, 1);
    // Without an account event, the last snapshot goes with the live mark: no new request.
    mark();
    const kept = await feed.read(false);
    assert(typeof kept === "object" && kept.liq === 94000 && kept.mark === 99000, "last snapshot, live mark");
    assert.equal(reads, 1);
    // A fill or margin change: the background share is gone, but this refresh is urgent and goes out,
    // so a position the owner just enlarged is never shown with its old liquidation price.
    liq = 94100;
    sockets["/private/ws/k"].emit("message", Buffer.from(JSON.stringify({ e: "ACCOUNT_UPDATE" })));
    mark();
    const changed = await feed.read(false);
    assert(typeof changed === "object" && changed.liq === 94100);
    assert.equal(reads, 2);
  } finally {
    feed.stop();
  }
});

test("a key vetted with an IP lock stops the watch if the lock is removed later", async () => {
  let lock = true;
  const http: typeof fetch = async () => Response.json({ ...readOnly, ipRestrict: lock });
  const locked = new Binance({ key: "k", secret: "s", ip: true }, http);
  assert.equal(await locked.readOnlyKey(), true);
  lock = false;
  assert.equal(await locked.readOnlyKey(), false);
  // A server that allows keys without an IP lock (BANNS_REQUIRE_KEY_IP=no) does not check it.
  assert.equal(await new Binance({ key: "k", secret: "s" }, http).readOnlyKey(), true);
});
