import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Db, INBOX_KEEP, PHONE_CHECKS_PER_DAY, Sealer } from "../src/db";
import { Registry } from "../src/registry";
import { INBOX_PER_HOUR, SETTINGS_PER_HOUR, csp, multi } from "../src/http";
import { CallBudget, Carrier } from "../src/phone";
import { Binance, Weights } from "../src/exchange";
import type { Dial, Phone, WatchService } from "../src/service";

const db0 = () => new Db(":memory:", new Sealer("cd".repeat(32)));
const addr = (n: number) => ("0x" + String(n).padStart(40, "0")) as `0x${string}`;
const start = Date.parse("2026-12-14T14:40:00Z");

class FakeCarrier implements Phone {
  suffix = "0000";
  async dial(_c: Dial) {}
  speak() {}
  hangup() {}
  attach(_s: WatchService) {}
}

async function harness(
  t: { after(fn: () => void): void },
  countries?: string[],
  checkKey?: (key: string, secret: string) => Promise<void>,
) {
  const db = db0();
  let now = start;
  const texts: { to: string; body: string }[] = [];
  const registry = new Registry(db, {
    mode: "rehearsal",
    carrier: () => new FakeCarrier() as unknown as Carrier,
    now: () => now,
  });
  const server = multi(
    {
      db,
      registry,
      vaultOwner: async () => addr(0),
      sms: async (to, body) => texts.push({ to, body }),
      countries,
      checkKey,
      now: () => now,
    },
    "/unused",
    "http://localhost:80",
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
    registry.close();
    db.close();
  });
  const a = server.address();
  assert(a && typeof a !== "string");
  const call = (path: string, token: string, body?: unknown) =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const req = request(
        "http://127.0.0.1:" + a.port + path,
        {
          method: body ? "POST" : "GET",
          headers: {
            host: "localhost",
            authorization: "Bearer " + token,
            ...(body ? { "content-type": "application/json" } : {}),
          },
        },
        (res) => {
          let data = "";
          res
            .setEncoding("utf8")
            .on("data", (c) => (data += c))
            .on("end", () => resolve({ status: res.statusCode!, json: JSON.parse(data) }));
        },
      ).on("error", reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  let n = 0;
  const user = () => {
    n++;
    return db.join(db.invite(), addr(n), addr(100 + n), "en", "Asia/Seoul", now);
  };
  return { db, texts, call, user, later: (ms: number) => (now += ms) };
}
const codeOf = (body: string) => body.match(/\d{6}/)![0];

test("a number is saved only after the code texted to it comes back", async (t) => {
  const h = await harness(t, ["+82"]);
  const { user, token } = h.user();
  assert.equal((await h.call("/api/me/phone", token, { phone: "+15551234567" })).json.error, "phone", "outside +82");
  assert.equal(h.texts.length, 0);
  const sent = await h.call("/api/me/phone", token, { phone: "+821011112222" });
  assert.equal(sent.status, 200);
  assert.equal(sent.json.verify, true);
  assert.ok(sent.json.missing.includes("phone"), "not saved yet");
  assert.equal(h.db.user(user.id)!.phone, undefined);
  assert.equal(h.texts[0].to, "+821011112222");
  const code = codeOf(h.texts[0].body);
  const wrong = code === "000000" ? "111111" : "000000";
  assert.equal((await h.call("/api/me/phone/verify", token, { code: wrong })).json.error, "code");
  const ok = await h.call("/api/me/phone/verify", token, { code });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.phone, "2222");
  assert.equal(h.db.user(user.id)!.phone, "+821011112222");
  assert.equal((await h.call("/api/me/phone/verify", token, { code })).json.error, "code", "a code works once");
});

test("five wrong codes end a check, a code expires, and sends are capped per day", async (t) => {
  const h = await harness(t);
  const { user, token } = h.user();
  await h.call("/api/me/phone", token, { phone: "+821011112222" });
  const code = codeOf(h.texts[0].body);
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) await h.call("/api/me/phone/verify", token, { code: wrong });
  assert.equal((await h.call("/api/me/phone/verify", token, { code })).json.error, "code", "locked after 5");
  await h.call("/api/me/phone", token, { phone: "+821011112222" });
  h.later(11 * 60000);
  assert.equal((await h.call("/api/me/phone/verify", token, { code: codeOf(h.texts[1].body) })).json.error, "code");
  for (let i = 2; i < PHONE_CHECKS_PER_DAY; i++) await h.call("/api/me/phone", token, { phone: "+821011112222" });
  assert.equal(h.texts.length, PHONE_CHECKS_PER_DAY);
  h.later(3600000); // past the hourly settings limit, still inside the day
  const over = await h.call("/api/me/phone", token, { phone: "+821011112222" });
  assert.equal(over.status, 429);
  assert.equal(h.texts.length, PHONE_CHECKS_PER_DAY, "no text past the daily cap");
  assert.equal(h.db.user(user.id)!.phone, undefined);
  h.later(86400000);
  assert.equal((await h.call("/api/me/phone", token, { phone: "+821011112222" })).status, 200, "a day later");
});

test("settings changes and forwarded messages are limited per user and hour", async (t) => {
  const h = await harness(t);
  const a = h.user(),
    b = h.user();
  for (let i = 0; i < SETTINGS_PER_HOUR; i++)
    assert.notEqual((await h.call("/api/me/binance", a.token, { key: "x", secret: "y" })).status, 429);
  assert.equal((await h.call("/api/me/binance", a.token, { key: "x", secret: "y" })).status, 429);
  assert.notEqual((await h.call("/api/me/binance", b.token, { key: "x", secret: "y" })).status, 429, "B unaffected");
  assert.equal((await h.call("/api/me", a.token)).status, 200, "reading stays open");
  for (let i = 0; i < INBOX_PER_HOUR; i++)
    assert.equal((await h.call("/api/inbox", a.token, { text: "note " + i })).status, 200);
  assert.equal((await h.call("/api/inbox", a.token, { text: "one more" })).status, 429);
  h.later(3600000);
  assert.equal((await h.call("/api/inbox", a.token, { text: "next hour" })).status, 200);
  assert.equal((await h.call("/api/me/binance", a.token, { key: "x", secret: "y" })).json.error, "binance");
});

test("only the newest forwarded messages are kept", () => {
  const db = db0();
  const { user } = db.join(db.invite(), addr(1), addr(2), "en", "Asia/Seoul");
  const s = db.scope(user.id);
  s.say("user", "my own words");
  for (let i = 0; i < INBOX_KEEP + 5; i++) s.forward("note " + i, start + i);
  const kept = s.inbox(INBOX_KEEP * 2);
  assert.equal(kept.length, INBOX_KEEP);
  assert.equal(kept[0].body, "note " + (INBOX_KEEP + 4));
  assert.equal(kept.at(-1)!.body, "note 5");
  assert.equal(s.history().length, 1, "the conversation is untouched");
  db.close();
});

test("one daily call budget is shared by every user's carrier", async () => {
  let now = start;
  const budget = new CallBudget(2, () => now);
  const placed: string[] = [];
  const carrier = (to: string) =>
    new Carrier(
      { sid: "AC" + "0".repeat(32), token: "t", to, from: "+821000000000", origin: "https://banns.example" },
      {
        create: async (o) => (placed.push(String(o.to)), { sid: "CA" + placed.length }),
        end: async () => ({}),
      },
      budget,
    );
  const a = carrier("+821011112222"),
    b = carrier("+821033334444");
  const dial = (id: number) => ({ id, prompt: "hi", lang: "en", seconds: 60 }) as unknown as Dial;
  await a.dial(dial(1));
  a.hangup(1);
  await b.dial(dial(2));
  b.hangup(2);
  await assert.rejects(a.dial(dial(3)), /budget/);
  a.hangup(3);
  assert.equal(placed.length, 2);
  now += 86400000;
  await b.dial(dial(4));
  assert.equal(placed.length, 3, "a new day");
});

test("the call budget lives in the database and keeps each user's first call of the day", () => {
  let now = start;
  const db = new Db(":memory:", new Sealer("cd".repeat(32)));
  const [a, b, c] = [1, 2, 3].map((n) => db.join(db.invite(), addr(n), addr(n + 10), "ko", "Asia/Seoul").user.id);
  const budget = new CallBudget(2, () => now, db, 1);
  budget.take(a);
  budget.take(a);
  // The server ceiling is reached, but b and c have not had a call today.
  budget.take(b);
  budget.take(c);
  assert.throws(() => budget.take(a), /budget/);
  assert.throws(() => budget.take(b), /budget/);
  // A restart builds a new budget on the same database: the count is not reset.
  const after = new CallBudget(2, () => now, db, 1);
  assert.throws(() => after.take(c), /budget/);
  now += 86400000 + 1;
  after.take(a);
  // The missed-call text gap is counted the same way: a reloaded service cannot text again at once.
  db.spend("text", a, now, { gap: 600000 });
  assert.throws(() => db.spend("text", a, now + 60000, { gap: 600000 }), /rate/);
  db.spend("text", b, now + 60000, { gap: 600000 });
  db.spend("text", a, now + 600001, { gap: 600000 });
  db.close();
});

test("every Binance client on the server draws from one weight budget and backs off together", async () => {
  let now = start;
  const weights = new Weights({ "fapi.binance.com": 15, "api.binance.com": 100 }, () => now);
  let hits = 0,
    reply: () => Response = () => Response.json({});
  const http: typeof fetch = async () => (hits++, reply());
  const a = new Binance({ key: "a", secret: "a" }, http, undefined, weights);
  const b = new Binance({ key: "b", secret: "b" }, http, undefined, weights);
  // A read-only key, then a snapshot of 15 weight: the second user's snapshot would pass the 15 allowed.
  const all = {
    enableReading: true,
    enableWithdrawals: false,
    enableInternalTransfer: false,
    enableMargin: false,
    enableFutures: false,
    permitsUniversalTransfer: false,
    enableVanillaOptions: false,
    enableSpotAndMarginTrading: false,
  };
  reply = () => Response.json(all);
  await a.inspect();
  assert.equal(hits, 4);
  await b.inspect();
  assert.equal(hits, 5, "b's permission check fits; its 15-weight snapshot does not");
  // The exchange's own count wins when it is higher.
  now += 60000;
  reply = () => Response.json(all, { headers: { "x-mbx-used-weight-1m": "19" } });
  await a.inspect();
  hits = 0;
  await b.inspect();
  assert.equal(hits, 1, "only the permission check, on the other host");
  // A 429 for one user cools the host for all of them.
  now += 60000;
  reply = () => new Response("{}", { status: 429, headers: { "retry-after": "120" } });
  assert.equal(await a.inspect(), "unavailable");
  reply = () => Response.json(all);
  hits = 0;
  now += 60000;
  assert.equal(await b.inspect(), "unavailable");
  assert.equal(hits, 0, "nothing sent while the host is cold");
  now += 61000;
  await b.inspect();
  assert.equal(hits, 4);
});

const READ_ONLY = {
  enableReading: true,
  enableWithdrawals: false,
  enableInternalTransfer: false,
  enableMargin: false,
  enableFutures: false,
  permitsUniversalTransfer: false,
  enableVanillaOptions: false,
  enableSpotAndMarginTrading: false,
};

test("a Binance key that can trade, move funds or be used from any IP is refused when it is entered", async (t) => {
  let rights: Record<string, boolean> = { ...READ_ONLY, ipRestrict: true };
  const http: typeof fetch = async () => Response.json(rights);
  const check = (key: string, secret: string) => new Binance({ key, secret }, http, undefined, new Weights()).vet();
  const h = await harness(t, undefined, check);
  const a = h.user();
  const key = { key: "k".repeat(64), secret: "s".repeat(64) };
  rights = { ...READ_ONLY, ipRestrict: true, enableFutures: true };
  assert.equal((await h.call("/api/me/binance", a.token, key)).json.error, "binance");
  assert.equal(h.db.user(a.user.id)!.binance, undefined, "nothing saved");
  rights = { ...READ_ONLY, ipRestrict: true, enableWithdrawals: true };
  assert.equal((await h.call("/api/me/binance", a.token, key)).json.error, "binance");
  // Read-only but usable from anywhere: refused with its own reason, so the app can say what to change.
  rights = { ...READ_ONLY, ipRestrict: false };
  assert.equal((await h.call("/api/me/binance", a.token, key)).json.error, "binance_ip");
  assert.equal(h.db.user(a.user.id)!.binance, undefined);
  rights = { ...READ_ONLY, ipRestrict: true };
  assert.equal((await h.call("/api/me/binance", a.token, key)).status, 200);
  assert.equal(h.db.user(a.user.id)!.binance?.key, key.key);
  // Binance unreachable: the key cannot be checked, so it is not saved.
  const down = await harness(t, undefined, async () => {
    throw Error("exchange");
  });
  const b = down.user();
  assert.equal((await down.call("/api/me/binance", b.token, key)).json.error, "binance");
});

test("usage limits live in the database: a restart does not hand out a fresh hour, and there is a server-wide day cap", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "banns-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "db.sqlite"),
    sealer = new Sealer("cd".repeat(32));
  let db = new Db(file, sealer);
  const a = db.join(db.invite(), addr(1), addr(101), "en", "Asia/Seoul", start).user.id;
  const b = db.join(db.invite(), addr(2), addr(102), "en", "Asia/Seoul", start).user.id;
  const limits = { hour: 3, day: 5, serverDay: 6 };
  for (let i = 0; i < 3; i++) db.spend("chat", a, start + i, limits);
  db.close();
  db = new Db(file, sealer);
  t.after(() => db.close());
  assert.throws(() => db.spend("chat", a, start + 10, limits), /rate/, "still counted after the restart");
  db.spend("inbox", a, start + 10, limits);
  db.spend("chat", a, start + 3600001, limits);
  db.spend("chat", a, start + 3600002, limits);
  assert.throws(() => db.spend("chat", a, start + 7200003, limits), /rate/, "5 a day");
  db.spend("chat", b, start + 7200004, limits);
  assert.throws(() => db.spend("chat", b, start + 7200005, limits), /rate/, "6 a day for everyone together");
  db.prune(start + 3 * 86400000);
  db.spend("chat", b, start + 3 * 86400000, limits);
});

test("HTML pages carry a Content-Security-Policy that allows only their own inline boot script", async (t) => {
  const dist = mkdtempSync(join(tmpdir(), "banns-dist-"));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  const page = "<!doctype html><script>boot()</script><div></div>";
  writeFileSync(join(dist, "index.html"), page);
  writeFileSync(join(dist, "app.js"), "1");
  const db = db0();
  const registry = new Registry(db, { mode: "demo" });
  const server = multi({ db, registry, vaultOwner: async () => addr(0) }, dist, "http://localhost:80");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
    registry.close();
    db.close();
  });
  const a = server.address();
  assert(a && typeof a !== "string");
  const head = (path: string) =>
    new Promise<Record<string, unknown>>((resolve, reject) =>
      request("http://127.0.0.1:" + a.port + path, { headers: { host: "localhost" } }, (res) => {
        res.resume();
        resolve(res.headers);
      })
        .on("error", reject)
        .end(),
    );
  const policy = String((await head("/index.html"))["content-security-policy"]);
  assert.equal(policy, csp(page));
  assert.match(policy, /script-src 'self' 'sha256-[A-Za-z0-9+/=]+'(;|$)/);
  assert.doesNotMatch(policy, /unsafe-inline'[^;]*;[^;]*connect|script-src[^;]*unsafe/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /connect-src 'self' https:\/\/bsc-testnet\.bnbchain\.org/);
  assert.equal((await head("/app.js"))["content-security-policy"], undefined);
});
