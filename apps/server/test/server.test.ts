import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store } from "../src/store";
import { TEXT_GAP, WatchService, type Dial, type Phone } from "../src/service";
import { Binance, readOnly, position, type Feed, fillsFrom } from "../src/exchange";
import { app } from "../src/http";
import { Visitors } from "../src/visitors";
import Anthropic from "@anthropic-ai/sdk";
import { classifier } from "../src/intent";
import { koreanVoice, twiml } from "../src/phone";
import { subscription } from "../src/push";
import { advises } from "@banns/agent/advice";
import type { Observation } from "@banns/watch/engine";
import { demoLiq, type Action } from "@banns/watch/session";

const startTime = Date.parse("2026-12-14T14:40:00Z");
const arm = {
  type: "arm",
  threshold: 3,
  end: "07:00",
  delay: 15,
  consent: true,
  backup: true,
  lang: "en",
  arm: "dialog",
} as const;
const breach: Action = { type: "simulate", side: "LONG", mark: 100000, liq: 99500, status: "ok" };
class FakePhone implements Phone {
  suffix = "0000";
  calls: Dial[] = [];
  words: string[] = [];
  stopped: number[] = [];
  closed: { id: number; ms: number }[] = [];
  async dial(call: Dial) {
    this.calls.push(call);
  }
  speak(_id: number, text: string) {
    this.words.push(text);
  }
  hangup(id: number) {
    this.stopped.push(id);
  }
  close(id: number, ms: number) {
    this.closed.push({ id, ms });
  }
  get id() {
    return this.calls.at(-1)!.id;
  }
  get pin() {
    return this.calls.at(-1)!.prompt.replace(/\D/g, "").slice(0, 4);
  }
}
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
async function rehearsal() {
  let now = startTime;
  const phone = new FakePhone();
  const service = new WatchService(new Store(":memory:", "rehearsal", "A"), { phone, now: () => now });
  service.command(arm);
  await settle();
  now += 1000;
  service.command(breach);
  await settle();
  return {
    phone,
    service,
    add: (sec: number) => {
      now += sec * 1000;
    },
  };
}
test("phone greeting has no account data, consent bound to one call, fresh followups", async () => {
  const { phone, service } = await rehearsal();
  try {
    assert.equal(phone.calls.length, 1);
    assert(!phone.calls[0].prompt.includes("99500"));
    assert(!JSON.stringify(service.view).includes('"pin"'));
    const id = phone.id;
    await service.reply(id, "Why?");
    assert.equal(phone.words.length, 0);
    assert(service.connected(id));
    assert(!service.connected(id));
    await service.reply(id, "Why?");
    assert.equal(phone.words.length, 0);
    service.command({ type: "verify", id, code: phone.pin });
    await settle();
    assert.match(phone.words[0], /0.50% from liquidation/);
    service.command({ ...breach, mark: 99900 });
    await settle();
    await service.reply(id, "What about now?");
    assert.match(phone.words.at(-1)!, /99,900/);
    await service.reply(id, "please close this position");
    assert.match(phone.words.at(-1)!, /read-only/);
    await service.reply(id, "risk acknowledged");
    assert(service.view.state.records[0].acknowledged);
    service.command({ type: "stop" });
    assert.equal(phone.stopped[0], id);
    await assert.rejects(service.question("What about now?", id));
  } finally {
    service.close();
  }
});
test("a verified call opens with the position, answers follow-ups and speaks first when the risk band changes", async () => {
  const { phone, service, add } = await rehearsal();
  try {
    const id = phone.id;
    service.connected(id);
    service.command({ ...breach, mark: 101500, size: 0.5, entry: 98000, leverage: 20 });
    await settle();
    service.command({ type: "verify", id, code: phone.pin });
    await settle();
    // (101500 − 98000) × 0.5 = 1,750 USDT, from the same verified reading as the prices.
    assert.match(phone.words[0], /the gap to liquidation was 3 percent or less\. You are about .* from liquidation\. Ask/);
    assert.doesNotMatch(phone.words[0], /98,000/);
    await service.reply(id, "how much am I making");
    assert.match(phone.words.at(-1)!, /profit is 1,750 USDT/);
    // The band moves from "inside 3%" to "inside 1%": said once without a question.
    add(11);
    service.command({ ...breach, mark: 99800, size: 0.5, entry: 98000, leverage: 20 });
    await settle();
    await settle();
    const spoken = phone.words.length;
    assert.match(phone.words.at(-1)!, /Update: .*inside one percent/);
    add(1);
    await service.tick();
    await settle();
    assert.equal(phone.words.length, spoken);
    await service.reply(id, "is it better than before?");
    assert.match(phone.words.at(-1)!, /Compared with detection .*0.50% to 0.30%, closer/);
  } finally {
    service.close();
  }
});
test("on a call, a trade urge is talked through one question at a time, then a status question still works", async () => {
  const { phone, service } = await rehearsal();
  try {
    const id = phone.id;
    service.connected(id);
    service.command({ type: "verify", id, code: phone.pin });
    await settle();
    await service.reply(id, "Should I add more here");
    assert.match(phone.words.at(-1)!, /read-only.*why this trade now/);
    // A question in the middle is answered, and the talk-through waits.
    // Speech-to-text usually drops the "?": still a question, answered, then the waiting question again.
    await service.reply(id, "what about now");
    assert.match(phone.words.at(-1)!, /99,500.*Back to my question: .*why this trade now/);
    await service.reply(id, "It bounced twice at this level");
    assert.match(phone.words.at(-1)!, /Where would you say you were wrong/);
    await service.reply(id, "below 99000");
    await service.reply(id, "about 50 dollars");
    const summary = phone.words.at(-1)!;
    assert.match(summary, /"It bounced twice at this level".*"below 99000".*"about 50 dollars"/);
    assert.deepEqual(advises(summary), []);
    // A second order on the same call gets the short read-only answer, not the questions again.
    await service.reply(id, "just buy it");
    assert.match(phone.words.at(-1)!, /^This call is read-only.*can.t recommend a trade or place an order/);
  } finally {
    service.close();
  }
});
test("three incorrect call numbers hang up without spoken prices", async () => {
  const { phone, service } = await rehearsal();
  service.connected(phone.id);
  for (let i = 0; i < 3; i++) assert.throws(() => service.command({ type: "verify", id: phone.id, code: "0000" }));
  assert.equal(service.view.call, undefined);
  assert.equal(phone.words.length, 0);
  assert.equal(service.view.state.records[0].delivery, "failed");
  service.close();
});
test("timeout, repeated ticks and late carrier callbacks never create a second dial", async () => {
  const { phone, service, add } = await rehearsal();
  add(150);
  await service.tick();
  service.ended(phone.id);
  assert.equal(service.view.call, undefined);
  assert.equal(service.view.state.records[0].delivery, "missed");
  assert.equal(phone.calls.length, 1);
  service.close();
});
test("failed carrier dispatch produces missed-call fallback without retry", async () => {
  const phone = new FakePhone();
  phone.dial = async (c) => {
    phone.calls.push(c);
    throw Error("declined");
  };
  const service = new WatchService(new Store(":memory:", "rehearsal", "B"), { phone, now: () => startTime });
  service.command(arm);
  await settle();
  service.command(breach);
  await settle();
  await service.tick();
  assert.equal(service.view.state.records[0].delivery, "failed");
  assert.equal(phone.calls.length, 1);
  service.close();
});
test("a missed call sends one plain text to the owner's number: no link, no amount, once per 10 minutes", async () => {
  let now = startTime;
  const phone = new FakePhone();
  const texts: string[] = [];
  phone.dial = async (c) => {
    phone.calls.push(c);
    throw Error("declined");
  };
  const service = new WatchService(new Store(":memory:", "rehearsal", "T"), {
    phone,
    now: () => now,
    text: async (body) => texts.push(body),
  });
  service.command({ ...arm, lang: "ko" });
  await settle();
  service.command(breach);
  await settle();
  await service.tick();
  await settle();
  assert.equal(texts.length, 1);
  assert.match(texts[0], /^\[Banns\] \(연습\) .*거래소 앱에서 직접 확인하세요. Banns 문자에는 링크가 없습니다.$/);
  assert.doesNotMatch(texts[0], /https?:|www\.|\d{3,}/);
  assert.ok(service.view.state.logs.some((l) => l.kind === "texted"));
  // A second failure inside 10 minutes does not text again.
  now += 60000;
  (service as unknown as { notify(k: string): void }).notify("missed");
  assert.equal(texts.length, 1);
  now += TEXT_GAP;
  (service as unknown as { notify(k: string): void }).notify("missed");
  assert.equal(texts.length, 2);
  service.close();
});
test("a canceled in-flight read cannot call after withdrawal, acknowledgment, recovery or expiry", async (t) => {
  for (const pick of ["stop", "ack", "recover", "expiry", "lost"])
    await t.test(pick, async () => {
      let now = startTime;
      const phone = new FakePhone();
      let pending!: (result: Observation) => void;
      const mock = () => ({ mark: 100000, liq: 99500, side: "LONG" as const, at: now });
      const feed: Feed = {
        start() {},
        stop() {},
        inspect: async () => mock(),
        read: async (force) => (force ? new Promise<Observation>((resolve) => (pending = resolve)) : mock()),
      };
      const store = new Store(":memory:", "live", "owner");
      const data = store.read(now);
      data.push = { endpoint: "https://web.push.apple.com/a", keys: { p256dh: "", auth: "" } };
      store.commit(data);
      const service = new WatchService(store, { feed, phone, now: () => now, push: async () => {} });
      assert.throws(() => service.command(arm), /probe/);
      await service.inspect();
      service.command(arm);
      await settle();
      const id = service.view.state.open!;
      assert(id);
      if (pick === "stop") service.command({ type: "stop" });
      if (pick === "ack") service.command({ type: "ack", id });
      if (pick === "expiry") now = service.view.state.rule.until;
      pending(pick === "lost" ? "unavailable" : { ...mock(), liq: pick === "recover" ? 94000 : 99500 });
      await settle();
      assert.equal(phone.calls.length, 0);
      service.close();
    });
});
test("shadow inspects a real shaped observation but cannot call or inject samples", async () => {
  const data = async () => ({ mark: 100000, liq: 99900, side: "LONG" as const, at: startTime });
  const feed: Feed = { start() {}, stop() {}, inspect: data, read: data };
  const phone = new FakePhone();
  const service = new WatchService(new Store(":memory:", "shadow", "A"), { feed, phone, now: () => startTime });
  await service.inspect();
  service.command(arm);
  await settle();
  assert.equal(service.view.state.records[0].delivery, "shadow");
  assert.equal(phone.calls.length, 0);
  assert.throws(() => service.command(breach));
  service.close();
});
test("SQLite restart retains dial reservation and separates accounts and modes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "banns-db-"));
  const file = join(dir, "state.db");
  try {
    const store = new Store(file, "live", "owner");
    const now = startTime;
    const data = store.read(now);
    data.push = { endpoint: "https://web.push.apple.com/abc", keys: { p256dh: "x", auth: "x" } };
    store.commit(data);
    const read = async () => ({ mark: 100000, liq: 99800, side: "LONG" as const, at: now });
    const feed: Feed = { start() {}, stop() {}, inspect: read, read };
    const phone = new FakePhone();
    const options = { phone, feed, now: () => now };
    const service = new WatchService(store, options);
    await service.inspect();
    service.command(arm);
    await settle();
    assert.equal(phone.calls.length, 1);
    service.close();
    const restarted = new WatchService(new Store(file, "live", "owner"), options);
    await restarted.tick();
    assert.equal(phone.calls.length, 1);
    assert.equal(restarted.view.state.records[0].delivery, "failed");
    restarted.close();
    for (const [mode, account] of [
      ["live", "different"],
      ["demo", "owner"],
    ] as const) {
      const other = new Store(file, mode, account);
      assert.equal(other.read(now).book.state.records.length, 0);
      other.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
const permissions = {
  enableReading: true,
  enableWithdrawals: false,
  enableInternalTransfer: false,
  enableMargin: false,
  enableFutures: false,
  permitsUniversalTransfer: false,
  enableSpotAndMarginTrading: false,
  enableVanillaOptions: false,
  enableFixReadOnly: true,
};
const account = { dualSidePosition: false, multiAssetsMargin: false };
const symbols = [{ symbol: "BTCUSDT", marginType: "ISOLATED" }];
const positionRow = {
  symbol: "BTCUSDT",
  positionSide: "BOTH",
  positionAmt: "-0.200",
  markPrice: "100000.0",
  liquidationPrice: "102000.0",
};
test("Binance permission check rejects missing and write-enabled flags", () => {
  assert(readOnly(permissions));
  for (const k of Object.keys(permissions)) {
    if (k === "enableReading" || k === "enableFixReadOnly") continue;
    assert(!readOnly({ ...permissions, [k]: true }));
    assert(!readOnly({ ...permissions, [k]: undefined }));
  }
  assert(!readOnly({ ...permissions, enablePortfolioMarginTrading: true }));
  assert(!readOnly({ ...permissions, enableReading: false }));
});
test("position parsing distinguishes unsupported, closed and missing", () => {
  const p = [positionRow];
  assert.equal(position({ ...account, dualSidePosition: true }, symbols, p, 1), "unsupported");
  assert.equal(position({ ...account, multiAssetsMargin: true }, symbols, p, 1), "unsupported");
  assert.equal(position(account, [{ ...symbols[0], marginType: "CROSSED" }], p, 1), "unsupported");
  assert.equal(position(account, symbols, [...p, ...p], 1), "unsupported");
  assert.equal(position(account, symbols, [{ ...p[0], positionSide: "LONG" }], 1), "unsupported");
  assert.equal(position(account, symbols, [{ ...p[0], liquidationPrice: "0" }], 1), "unavailable");
  assert.equal(position(account, symbols, [{ ...p[0], positionAmt: null }], 1), "unavailable");
  assert.equal(position(account, symbols, [], 1), "closed");
  assert.equal(position(account, symbols, null, 1), "unavailable");
  assert.deepEqual(position(account, symbols, p, 1), { side: "SHORT", mark: 100000, liq: 102000, at: 1, size: 0.2 });
  // Entry and leverage are read when present and sane, and left out otherwise.
  assert.deepEqual(position(account, [{ ...symbols[0], leverage: 10 }], [{ ...p[0], entryPrice: "99000.5" }], 1), {
    side: "SHORT",
    mark: 100000,
    liq: 102000,
    at: 1,
    size: 0.2,
    entry: 99000.5,
    leverage: 10,
  });
  assert.deepEqual(position(account, [{ ...symbols[0], leverage: 900 }], [{ ...p[0], entryPrice: "0.0" }], 1), {
    side: "SHORT",
    mark: 100000,
    liq: 102000,
    at: 1,
    size: 0.2,
  });
});
test("account preflight issues only the four expected GETs and fails closed", async () => {
  const paths: string[] = [];
  const fake: typeof fetch = async (url, init) => {
    const { pathname } = new URL(String(url));
    assert.equal(init?.method, "GET");
    paths.push(pathname);
    return Response.json([permissions, account, symbols, [positionRow]][paths.length - 1] ?? {});
  };
  const client = new Binance({ key: "test", secret: "fixture" }, fake);
  assert.equal(typeof (await client.inspect()), "object");
  assert.deepEqual(paths, [
    "/sapi/v1/account/apiRestrictions",
    "/fapi/v1/accountConfig",
    "/fapi/v1/symbolConfig",
    "/fapi/v3/positionRisk",
  ]);
  assert.equal(await client.inspect(), "unsupported");
  assert.equal(paths.length, 5);
});
test("trade history is read with signed GETs in 7-day windows and malformed rows fail closed", async () => {
  const row = (time: number, side: string, qty: string, pnl: string) => ({
    symbol: "BTCUSDT",
    side,
    price: "100000",
    qty,
    realizedPnl: pnl,
    commission: "0.4",
    commissionAsset: "USDT",
    time,
  });
  const now = Date.now();
  const urls: URL[] = [];
  const fake: typeof fetch = async (url, init) => {
    const u = new URL(String(url));
    assert.equal(init?.method, "GET");
    urls.push(u);
    if (u.pathname === "/sapi/v1/account/apiRestrictions") return Response.json(permissions);
    // The whole round trip in the first window; the other windows are empty.
    return Response.json(
      // 1: permissions, 2: the size held now, 3: the first fill window.
      urls.length === 3
        ? [row(now - 29 * 86400000, "BUY", "0.01", "0"), row(now - 29 * 86400000 + 60000, "SELL", "0.01", "5")]
        : [],
    );
  };
  const client = new Binance({ key: "test", secret: "fixture" }, fake);
  const trades = await client.trades(30);
  assert.ok(Array.isArray(trades));
  assert.equal(trades.length, 1);
  assert.equal(trades[0].pnl, 5 - 0.8);
  const windows = urls.filter((u) => u.pathname === "/fapi/v1/userTrades");
  assert.equal(windows.length, 5);
  assert.equal(urls[1].pathname, "/fapi/v3/positionRisk");
  for (const w of windows) {
    assert.equal(w.searchParams.get("symbol"), "BTCUSDT");
    assert.ok(Number(w.searchParams.get("endTime")) - Number(w.searchParams.get("startTime")) < 7 * 86400000);
    assert.ok(w.searchParams.get("signature"));
  }
  // Cached for a few minutes: a second ask does not hit the exchange again.
  await client.trades(30);
  assert.equal(urls.filter((u) => u.pathname === "/fapi/v1/userTrades").length, 5);

  // A window with more than 1000 fills is paged from the last fill's time; the same fill is not counted twice.
  const busy = now - 3 * 86400000;
  const many = Array.from({ length: 1200 }, (_, i) => ({
    ...row(busy + Math.floor(i / 2) * 1000, i % 2 ? "SELL" : "BUY", "0.01", i % 2 ? "1" : "0"),
    id: i + 1,
  }));
  const asked: URL[] = [];
  const paged = new Binance({ key: "test", secret: "fixture" }, async (url) => {
    const u = new URL(String(url));
    asked.push(u);
    if (u.pathname === "/sapi/v1/account/apiRestrictions") return Response.json(permissions);
    const from = Number(u.searchParams.get("startTime")),
      to = Number(u.searchParams.get("endTime"));
    return Response.json(many.filter((f) => f.time >= from && f.time <= to).slice(0, 1000));
  });
  const all = await paged.trades(7);
  assert.ok(Array.isArray(all));
  assert.equal(all.length, 600, "every round trip, none doubled");
  assert.equal(asked.filter((u) => u.pathname === "/fapi/v1/userTrades").length, 2);

  assert.equal(fillsFrom([{ ...row(1, "BUY", "x", "0") }]), undefined);
  assert.equal(fillsFrom([{ ...row(1, "HOLD", "1", "0") }]), undefined);
  assert.equal(fillsFrom({}), undefined);
  // A fee paid in BNB is left out rather than priced.
  assert.equal(fillsFrom([{ ...row(1, "BUY", "1", "0"), commissionAsset: "BNB" }])![0].commission, 0);
});
test("the call classifier is optional, cannot override local rules, and returns only known labels", async () => {
  const sent: Record<string, unknown>[] = [];
  let reply: unknown = { intent: "why" };
  const fake = {
    messages: {
      async create(body: Record<string, unknown>, opts: { timeout: number; maxRetries: number }) {
        sent.push(body);
        assert.equal(opts.maxRetries, 0);
        if (reply instanceof Error) throw reply;
        return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(reply) }] };
      },
    },
  } as unknown as Anthropic;
  const label = classifier(fake);
  assert.equal(await label("sell now"), "trade");
  assert.equal(await label("아까보다 나아졌어?"), "compare");
  assert.equal(await label("내 포지션 손익 얼마야"), "position");
  assert.equal(await label("레버리지 몇 배야"), "position");
  assert.equal(await label("증거금 늘려줘"), "trade");
  assert.equal(sent.length, 0);
  assert.equal(await label("98765"), "why");
  assert.equal(sent[0].model, "claude-haiku-5-5");
  assert.doesNotMatch(JSON.stringify(sent[0].messages), /98765/);
  reply = { intent: "arbitrary words" };
  assert.equal(await label("explain"), "unknown");
  reply = Error("timeout");
  assert.equal(await label("explain"), "unknown");
});
test("Korean ConversationRelay is interruptible and has no recording verb", () => {
  const xml = twiml("wss://example.org/relay", { id: 123, lang: "ko", prompt: "확인 & 통화", seconds: 120 });
  assert.match(xml, /language="ko-KR"/);
  // The Korean voice and recognizer are named, not left to the provider's default.
  assert.match(
    xml,
    /ttsProvider="Google" voice="ko-KR-Neural2-A" transcriptionProvider="Google" speechModel="telephony"/,
  );
  assert.doesNotMatch(
    twiml("wss://example.org/relay", { id: 1, lang: "en", prompt: "hi", seconds: 60 }),
    /ko-KR-Neural2/,
  );
  assert.equal(koreanVoice({ BANNS_KO_VOICE: "ko-KR-Wavenet-B" }).voice, "ko-KR-Wavenet-B");
  assert.throws(() => koreanVoice({ BANNS_KO_VOICE: '"><Play>' }), /BANNS_KO_VOICE/);
  assert.match(xml, /interruptible="speech"/);
  assert.match(xml, /확인 &amp; 통화/);
  assert.doesNotMatch(xml, /Record/);
});
test("unrecognized push destinations and missing keys are rejected", () => {
  assert.throws(() => subscription({ endpoint: "https://other.example.org", keys: {} }));
  assert.throws(() => subscription({ endpoint: "https://fcm.googleapis.com/test", keys: { auth: "", p256dh: "" } }));
});
test("HTTP API requires the owner, has no caching and does not expose credentials", async () => {
  const s = new WatchService(new Store(":memory:", "demo", "http"), {});
  const server = app(s, "/unused", "private-test-token", "http://localhost:80");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const a = server.address();
  assert(a && typeof a !== "string");
  const url = "http://127.0.0.1:" + a.port + "/api/night/state";
  const headers = { Authorization: "Bearer private-test-token" };
  try {
    const blocked = await fetch(url);
    assert.equal(blocked.status, 403);
    const { request } = await import("node:http");
    const get = (auth: boolean) =>
      new Promise<{ status: number; data: string }>((resolve, reject) => {
        request(url, { headers: { host: "localhost", ...(auth ? headers : {}) } }, (res) => {
          let data = "";
          assert.equal(res.headers["cache-control"], "no-store");
          res
            .setEncoding("utf8")
            .on("data", (c) => (data += c))
            .on("end", () => resolve({ data, status: res.statusCode! }));
        })
          .on("error", reject)
          .end();
      });
    assert.equal((await get(false)).status, 401);
    const response = await get(true);
    assert.equal(response.status, 200);
    assert(!response.data.includes("private-test-token"));
  } finally {
    server.close();
    s.close();
  }
});

test("no live dial when the call budget is spent, and no loss of the push fallback", async () => {
  const phone = new FakePhone();
  const messages: string[] = [];
  const db = new Store(":memory:", "live", "quota");
  const data = db.read(startTime);
  data.push = { endpoint: "https://web.push.apple.com/abc", keys: { p256dh: "fixture", auth: "fixture" } };
  db.commit(data, startTime);
  const read = async () => ({ mark: 100000, liq: 99800, side: "LONG" as const, at: startTime });
  const feed: Feed = { start() {}, stop() {}, inspect: read, read };
  const service = new WatchService(db, {
    feed,
    phone,
    now: () => startTime,
    maxCalls: 0,
    push: async (_sub, _lang, kind) => {
      messages.push(kind);
    },
  });
  await service.inspect();
  service.command(arm);
  await settle();
  assert.equal(phone.calls.length, 0);
  assert.equal(service.view.config?.callsLeft, 0);
  assert.equal(service.view.state.records[0].delivery, "limited");
  assert.deepEqual(messages, ["risk", "missed"]);
  service.close();
});
test("scheduled expiry requests feedback once, without sending any account data", async () => {
  let clock = startTime;
  const db = new Store(":memory:", "shadow", "push");
  const data = db.read(clock);
  data.push = { endpoint: "https://web.push.apple.com/abc", keys: { p256dh: "test", auth: "test" } };
  db.commit(data, clock);
  const messages: string[] = [];
  const read = async () => ({ mark: 100000, liq: 99800, side: "LONG" as const, at: clock });
  const service = new WatchService(db, {
    feed: { start() {}, stop() {}, read, inspect: read },
    now: () => clock,
    push: async (_sub, _lang, kind) => {
      messages.push(kind);
    },
  });
  await service.inspect();
  service.command(arm);
  await settle();
  clock = service.view.state.rule.until;
  await service.tick();
  await service.tick();
  assert.deepEqual(messages, ["risk", "review"]);
  assert(!service.view.state.active);
  service.close();
});

test("a fresh drill never dials on the last rehearsal's urgent sample", async () => {
  const { phone, service, add } = await rehearsal();
  try {
    service.command({ type: "stop" });
    add(5);
    service.command(arm);
    await settle();
    assert.equal(phone.calls.length, 1);
    assert.equal(service.view.call, undefined);
    assert.equal(service.view.state.current?.liq, demoLiq(6));
    assert.equal(service.view.state.open, undefined);
  } finally {
    service.close();
  }
});
test("after the owner acknowledged at 2%, entering 1% calls once more and both acknowledgments are kept", async () => {
  let now = startTime;
  const phone = new FakePhone();
  const acks: { id: number; at: number; liq?: number }[] = [];
  const service = new WatchService(new Store(":memory:", "rehearsal", "A"), {
    phone,
    now: () => now,
    onAck: (id, at, seen) => acks.push({ id, at, liq: seen?.liq }),
  });
  const step = async (sec = 1) => {
    now += sec * 1000;
    await service.tick();
    await settle();
  };
  try {
    service.command(arm);
    await settle();
    service.command({ ...breach, liq: 98000 });
    for (let i = 0; i < 17 && !phone.calls.length; i++) await step();
    assert.equal(phone.calls.length, 1, "first call after the delay");
    const id = phone.id;
    service.connected(id);
    service.command({ type: "verify", id, code: phone.pin });
    await settle();
    assert.match(phone.words[0], /^(?!Calling again)/);
    service.command({ type: "ack", id });
    assert.deepEqual(acks, [{ id, at: now, liq: 98000 }]);
    service.command({ type: "hangup", id });
    await step();
    service.command({ ...breach, liq: 98500 });
    await step();
    assert.equal(phone.calls.length, 1, "1.5% is not a new 1% entry");
    service.command({ ...breach, liq: 99200 });
    await step();
    await step();
    assert.equal(phone.calls.length, 2, "newly inside 1%: one more call");
    service.connected(id);
    service.command({ type: "verify", id, code: phone.pin });
    await settle();
    assert.match(
      phone.words.at(-1)!,
      /^Calling again: you are now inside one percent.*Compared with you acknowledged at .*2\.00% to 0\.80%, closer/,
    );
    service.command({ type: "ack", id });
    assert.equal(acks.length, 2);
    assert.equal(acks[1].liq, 99200);
    service.command({ type: "hangup", id });
    for (let i = 0; i < 5; i++) await step();
    assert.equal(phone.calls.length, 2, "never a third call for the same incident");
  } finally {
    service.close();
  }
});

test("got it on a call acknowledges, says goodbye and ends the call; a question with it does not", async () => {
  const { phone, service } = await rehearsal();
  try {
    const id = phone.id;
    assert(service.connected(id));
    service.command({ type: "verify", id, code: phone.pin });
    await settle();
    await service.reply(id, "Got it, what about now?");
    assert.equal(service.view.state.records[0].acknowledged, undefined);
    assert.match(phone.words.at(-1)!, /first alert/);
    assert.equal(phone.closed.length, 0);
    await service.reply(id, "Got it.");
    assert(service.view.state.records[0].acknowledged);
    assert.match(phone.words.at(-1)!, /^Acknowledged\. I'll keep watching\. .*Goodbye\.$/);
    assert.equal(phone.closed.length, 1);
    assert.equal(phone.closed[0].id, id);
    assert(phone.closed[0].ms > 1500 && phone.closed[0].ms < 15000);
    // Typed in the app during the call: the goodbye ends the phone call at once.
    await service.ask("ok", id);
    assert.deepEqual(phone.closed.at(-1), { id, ms: 0 });
  } finally {
    service.close();
  }
});

test("a demo shown to several people gives each browser its own watch", async () => {
  const s = new WatchService(new Store(":memory:", "demo", "shared"), {});
  let clock = 0;
  const visitors = new Visitors(2, 60000, () => clock);
  const server = app(s, "/unused", "", "http://localhost:80", undefined, visitors);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const a = server.address();
  assert(a && typeof a !== "string");
  const { request } = await import("node:http");
  const call = (path: string, who: string, body?: unknown) =>
    new Promise<{ status: number; data: string }>((resolve, reject) => {
      const req = request(
        "http://127.0.0.1:" + a.port + "/api/night/" + path,
        {
          method: body ? "POST" : "GET",
          headers: {
            host: "localhost",
            origin: "http://localhost:80",
            "content-type": "application/json",
            ...(who ? { "x-banns-visitor": who } : {}),
          },
        },
        (res) => {
          let data = "";
          res
            .setEncoding("utf8")
            .on("data", (c) => (data += c))
            .on("end", () => resolve({ data, status: res.statusCode! }));
        },
      ).on("error", reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  const one = "visitor-one-0000000000",
    two = "visitor-two-0000000000";
  try {
    const started = await call("action", one, { type: "walkthrough", lang: "ko" });
    assert.equal(started.status, 200, started.data);
    assert.ok(JSON.parse(started.data).call, "the first visitor's demo call rings");
    const other = JSON.parse((await call("state", two)).data);
    assert.equal(other.call, undefined, "and not on the second visitor's screen");
    assert.equal(other.state.records.length, 0);
    assert.equal(JSON.parse((await call("state", "")).data).state.records.length, 0, "nor the owner's");
    assert.equal(visitors.size, 2);
    clock = 120000;
    visitors.prune();
    assert.equal(visitors.size, 0, "idle visitors are dropped");
    assert.equal(Visitors.valid("short"), false);
  } finally {
    server.close();
    visitors.close();
    s.close();
  }
});

test("switching to the authenticated app stops voice without verifying, acknowledging or leaking a price", async () => {
  const { phone, service } = await rehearsal();
  try {
    const id = phone.id;
    assert.throws(() => service.command({ type: "screen", id }));
    assert.ok(service.connected(id));
    assert.throws(() => service.command({ type: "screen", id: id + 1 }));
    service.command({ type: "screen", id });
    const r = service.view.state.records[0];
    assert.equal(r.delivery, "screen");
    assert.ok(r.screenAt);
    assert.equal(r.verified, undefined);
    assert.equal(r.acknowledged, undefined);
    assert.equal(service.view.state.open, id);
    assert.equal(service.view.call, undefined);
    assert.equal(service.view.state.active, true);
    assert.throws(() => service.command({ type: "verify", id, code: phone.pin }));
    await service.reply(id, "What is my position?");
    assert.deepEqual(phone.words, []);
    assert.deepEqual(phone.stopped, [id]);
  } finally {
    service.close();
  }
});

test("rehearsal counts classification attempts without keeping the question or calling a label correct", async () => {
  const phone = new FakePhone();
  let now = startTime;
  const service = new WatchService(new Store(":memory:", "rehearsal", "A"), {
    phone, now: () => now, classify: async () => "now",
  });
  try {
    service.command(arm);
    await settle();
    now += 1000;
    service.command(breach);
    await settle();
    service.connected(phone.id);
    assert.throws(() => service.command({ type: "verify", id: phone.id, code: "0000" }));
    service.command({ type: "verify", id: phone.id, code: phone.pin });
    await settle();
    await service.reply(phone.id, "private phrase for testing");
    await service.reply(phone.id, "What about now?");
    const r = service.view.state.records[0];
    assert.equal(r.wrongCodes, 1);
    assert.deepEqual(r.questions, { total: 2, ambiguous: 1, resolved: 1 });
    assert.doesNotMatch(JSON.stringify(service.view), /private phrase|0000"\s*,\s*"code"/);
  } finally {
    service.close();
  }
});
