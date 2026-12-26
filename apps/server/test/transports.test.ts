import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as pause } from "node:timers/promises";
import { createServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import twilio from "twilio";
import { WatchService } from "../src/service";
import { Carrier, Switchboard } from "../src/phone";
import { Store } from "../src/store";
import { Binance } from "../src/exchange";

async function listen() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const a = server.address();
  assert(a && typeof a !== "string");
  return { server, base: "ws://127.0.0.1:" + a.port };
}
async function eventually(f: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (f()) return;
    await pause(5);
  }
  assert.fail("Local fixture did not reach the expected state");
}

test(
  "local WebSocket exchange delivers mark updates, invalidates positions and detects disconnect",
  { timeout: 5000 },
  async () => {
    const { server, base } = await listen();
    const sockets: Map<string, WebSocket> = new Map();
    const ws = new WebSocketServer({ server });
    ws.on("connection", (s, r) => sockets.set(r.url!, s));
    let wake = 0,
      positionReads = 0,
      liq = 94000;
    const http: typeof fetch = async (input) => {
      switch (new URL(String(input)).pathname) {
        case "/sapi/v1/account/apiRestrictions":
          return Response.json({
            enableReading: true,
            enableWithdrawals: false,
            enableMargin: false,
            enableFutures: false,
            enableInternalTransfer: false,
            permitsUniversalTransfer: false,
            enableVanillaOptions: false,
            enableSpotAndMarginTrading: false,
          });
        case "/fapi/v1/listenKey":
          return Response.json({ listenKey: "demo" });
        case "/fapi/v1/accountConfig":
          return Response.json({ multiAssetsMargin: false, dualSidePosition: false });
        case "/fapi/v1/symbolConfig":
          return Response.json([{ symbol: "BTCUSDT", marginType: "ISOLATED" }]);
        case "/fapi/v3/positionRisk":
          positionReads++;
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
          throw Error("unexpected path");
      }
    };
    const feed = new Binance({ key: "fixture", secret: "fixture" }, http, (path) => new WebSocket(base + path));
    try {
      feed.start(() => wake++);
      await eventually(() => sockets.size === 2);
      const market = sockets.get("/market/ws/btcusdt@markPrice@1s")!;
      const privateStream = sockets.get("/private/ws/demo")!;
      const mark = () => market.send(JSON.stringify({ e: "markPriceUpdate", s: "BTCUSDT", E: Date.now(), p: "99000" }));
      mark();
      await eventually(() => wake >= 1);
      let data = await feed.read(false);
      assert(typeof data === "object" && data.liq === 94000);
      await pause(10);
      mark();
      await pause(20);
      data = await feed.read(false);
      assert(typeof data === "object" && data.mark === 99000);
      assert.equal(positionReads, 1);
      liq = 98000;
      privateStream.send(JSON.stringify({ e: "ACCOUNT_UPDATE" }));
      await eventually(() => wake >= 2);
      data = await feed.read(false);
      assert(typeof data === "object" && data.liq === 98000);
      assert.equal(positionReads, 2);
      data = await feed.read(true);
      assert(typeof data === "object" && data.mark === 100000);
      assert.equal(positionReads, 3);
      privateStream.terminate();
      await eventually(() => wake >= 3);
      assert.equal(await feed.read(true), "unavailable");
    } finally {
      feed.stop();
      ws.close();
      server.close();
    }
  },
);

test("local ConversationRelay setup, user verification, streaming Q&A and hangup", { timeout: 6000 }, async () => {
  const { server, base } = await listen();
  const token = "local_fixture",
    sid = "AC" + "a".repeat(32),
    callSid = "CA" + "b".repeat(32);
  const origin = "https://example.org";
  let xml = "",
    stopped = "";
  const carrier = new Carrier(
    { token, sid, origin, to: "+12025550100", from: "+12025550101" },
    {
      async create(o) {
        xml = String(o.twiml);
        assert.equal(o.record, false);
        return { sid: callSid };
      },
      async end(id) {
        stopped = id;
      },
    },
  );
  const service = new WatchService(new Store(":memory:", "rehearsal", "local"), { phone: carrier });
  carrier.bind(server, service);
  let socket: WebSocket | undefined;
  try {
    service.command({
      type: "arm",
      end: "07:00",
      threshold: 3,
      delay: 15,
      arm: "dialog",
      lang: "en",
      consent: true,
      backup: true,
    });
    await pause(5);
    service.command({ type: "simulate", side: "LONG", mark: 100000, liq: 99500, status: "ok" });
    await eventually(() => !!xml);
    const path = xml.match(/url="wss:\/\/example.org([^"]+)"/)![1];
    const code = xml.match(/number is ([0-9, ]+)/)![1].replace(/\D/g, "");
    const signature = twilio.getExpectedTwilioSignature(token, origin + path, {});
    socket = new WebSocket(base + path, { headers: { "x-twilio-signature": signature } });
    const words: string[] = [];
    socket.on("message", (m) => words.push(JSON.parse(m.toString()).token));
    await once(socket, "open");
    socket.send(JSON.stringify({ type: "setup", callSid, accountSid: sid }));
    await eventually(() => service.view.call?.stage === "verify");
    socket.send(JSON.stringify({ type: "prompt", last: true, voicePrompt: "What is my price?" }));
    await pause(10);
    assert.equal(words.length, 0);
    service.command({ type: "verify", id: service.view.call!.id, code });
    await eventually(() => words.length === 1);
    assert.match(words[0], /0.50% from liquidation/);
    socket.send(JSON.stringify({ type: "interrupt" }));
    socket.send(JSON.stringify({ type: "prompt", last: false, voicePrompt: "What is..." }));
    socket.send(JSON.stringify({ type: "prompt", last: true, voicePrompt: "Close it for me" }));
    await eventually(() => words.length === 2);
    assert.match(words[1], /read-only/);
    // A goodbye ends the relay session; ConversationRelay then reaches the TwiML <Hangup/>.
    const ended = new Promise((resolve) =>
      socket!.on("message", (m) => JSON.parse(m.toString()).type === "end" && resolve(true)),
    );
    carrier.close(service.view.call!.id, 1);
    assert.equal(await ended, true);
    assert.match(xml, /<\/Connect><Hangup\/>/);
    const statusPath = path.replace("/relay/", "/status/");
    const params = { AccountSid: sid, CallSid: callSid, CallStatus: "completed" };
    assert(carrier.status(statusPath, twilio.getExpectedTwilioSignature(token, origin + statusPath, params), params));
    assert.equal(stopped, callSid);
    assert.equal(service.view.call, undefined);
  } finally {
    socket?.terminate();
    service.close();
    server.close();
  }
});

test(
  "one server, two users: a relay socket and a status callback reach only the carrier that placed the call",
  { timeout: 6000 },
  async () => {
    const { server, base } = await listen();
    const token = "local_fixture",
      sid = "AC" + "a".repeat(32);
    const origin = "https://example.org";
    const board = new Switchboard();
    board.bind(server);
    const xml: Record<string, string> = {};
    const make = (who: "a" | "b", to: string) => {
      const carrier = new Carrier(
        { token, sid, origin, to, from: "+12025550101" },
        {
          async create(o) {
            xml[who] = String(o.twiml);
            return { sid: "CA" + who.repeat(32) };
          },
          async end() {},
        },
      );
      const service = new WatchService(new Store(":memory:", "rehearsal", who), { phone: carrier });
      carrier.attach(service);
      board.add(carrier);
      return { carrier, service };
    };
    const A = make("a", "+12025550100"),
      B = make("b", "+12025550102");
    const sockets: WebSocket[] = [];
    try {
      for (const x of [A, B])
        x.service.command({
          type: "arm",
          end: "07:00",
          threshold: 3,
          delay: 15,
          arm: "dialog",
          lang: "en",
          consent: true,
          backup: true,
        });
      await pause(5);
      A.service.command({ type: "simulate", side: "LONG", mark: 100000, liq: 99500, status: "ok" });
      await eventually(() => !!xml.a);
      assert.equal(xml.b, undefined, "only A's watch dialed");
      const path = xml.a.match(/url="wss:\/\/example.org([^"]+)"/)![1];
      const signature = twilio.getExpectedTwilioSignature(token, origin + path, {});
      // A forged slug is refused; A's real slug opens A's relay and moves only A's call forward.
      const forged = new WebSocket(base + "/night/relay/" + "0".repeat(48), {
        headers: { "x-twilio-signature": signature },
      });
      let refused = false;
      forged.on("error", () => (refused = true));
      await new Promise((resolve) => forged.on("close", resolve));
      assert(refused, "forged slug refused");
      const socket = new WebSocket(base + path, { headers: { "x-twilio-signature": signature } });
      sockets.push(socket);
      await once(socket, "open");
      socket.send(JSON.stringify({ type: "setup", callSid: "CA" + "a".repeat(32), accountSid: sid }));
      await eventually(() => A.service.view.call?.stage === "verify");
      assert.equal(B.service.view.call, undefined);
      const statusPath = path.replace("/relay/", "/status/");
      const params = { AccountSid: sid, CallSid: "CA" + "a".repeat(32), CallStatus: "completed" };
      assert.equal(board.status(statusPath.replace(/[0-9a-f]{48}$/, "f".repeat(48)), "x", params), false);
      assert(board.status(statusPath, twilio.getExpectedTwilioSignature(token, origin + statusPath, params), params));
      assert.equal(A.service.view.call, undefined);
    } finally {
      for (const s of sockets) s.terminate();
      A.service.close();
      B.service.close();
      server.close();
    }
  },
);
