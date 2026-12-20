import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { Db, Sealer, nextKst } from "../src/db";
import { Registry } from "../src/registry";
import { Scheduler } from "../src/scheduler";
import { multi } from "../src/http";
import { create } from "@banns/watch/session";

const clock = Date.parse("2026-12-14T14:40:00Z");
const open = () => new Db(":memory:", new Sealer("cd".repeat(32)));
const signup = { lang: "ko" as const, tz: "Asia/Seoul" };
const credential = "bw_" + "1".repeat(64);
const arm = { type: "arm", threshold: 3, delay: 15, end: "07:00", arm: "dialog", lang: "ko", consent: true, backup: true } as const;

test("invite-only watch accounts rotate sessions, isolate threads and cannot log in as a wallet", t => {
  const db = open();
  t.after(() => db.close());
  const invite = db.invite();
  const a = db.watchAccount(credential, clock, { ...signup, invite });
  assert.throws(() => db.watchAccount(credential, clock, { ...signup, invite }), /invite/);
  assert.throws(() => db.watchAccount(a.user.owner, clock), /owner/);
  const b = db.watchAccount(credential, clock);
  assert.equal(a.user.id, b.user.id);
  assert.equal(db.byToken(a.token, clock), undefined);
  assert.equal(db.byToken(b.token, clock)?.id, a.user.id);
  const scope = db.scope(a.user.id);
  scope.say("user", "one", clock, "a");
  scope.say("user", "two", clock, "b");
  scope.forward("forwarded", clock);
  assert.deepEqual(scope.history(12, "b").map(m => m.body), ["two"]);
  db.scope(a.user.id).clearChat();
  assert.equal(scope.epochs.chat, 1);
  assert.equal(scope.history().length, 0);
  assert.equal(scope.inbox().length, 1);
});

test("expired night never rolls to tomorrow and a running daily task cannot reappear after replacement", async t => {
  const db = open();
  let now = clock;
  const registry = new Registry(db, { mode: "demo", now: () => now });
  t.after(() => { registry.close(); db.close(); });
  const { user } = db.watchAccount(credential, clock, { ...signup, invite: db.invite() });
  const scope = db.scope(user.id);
  const old = Number(scope.tasks()[0].id);
  assert.ok(db.claim(old));
  scope.replaceDaily("morning_brief", { at: "09:00" }, nextKst(now, "09:00"));
  db.finish(old, now, "ok", nextKst(now, "07:30"));
  assert.equal(scope.tasks().filter(t => t.status === "scheduled").length, 1);
  const service = registry.get(user.id)!;
  service.command(arm);
  service.command({ type: "stop" });
  scope.addTask("night_watch", { end: "07:00", threshold: 3 }, now);
  now = nextKst(now, "07:00");
  await new Scheduler({ db, registry, now: () => now }).tick();
  assert.equal(scope.tasks().at(-1)?.last_result, "expired");
  assert.equal(service.active, false);
});

test("erase clears incident facts, acks, calls, briefs and push while retaining cost counters", t => {
  const db = open();
  const registry = new Registry(db, { mode: "demo", now: () => clock });
  t.after(() => { registry.close(); db.close(); });
  const { user } = db.watchAccount(credential, clock, { ...signup, invite: db.invite() });
  const scope = db.scope(user.id);
  const book = create("demo", clock);
  scope.writeWatch(JSON.stringify({ book, calls: [clock], lows: [{ at: clock, pct: 1 }] }));
  scope.dialed(1, clock);
  scope.ack(1, clock);
  scope.addBrief(clock, { kind: "morning", text: "old" });
  const service = registry.get(user.id)!;
  service.command({ type: "erase" });
  assert.deepEqual(service.record.lows, []);
  assert.deepEqual(scope.calls(), []);
  assert.deepEqual(scope.acks(), []);
  assert.deepEqual(scope.briefs(), []);
  assert.deepEqual(JSON.parse(scope.readWatch()!).calls, [clock]);
});

test("inactive feed gets a single read without arming, and an idle account cannot mask a degraded active watch", async t => {
  const db = open();
  let probes = 0, now = clock;
  const registry = new Registry(db, { mode: "shadow", now: () => now, feed: () => ({
    inspect: async () => { probes++; return { mark: 100, liq: 98, at: clock, side: "LONG" }; },
    read: async () => "unavailable", start() {}, stop() {},
  }) });
  t.after(() => { registry.close(); db.close(); });
  for (const char of ["1","2"]) {
    const { user } = db.watchAccount("bw_" + char.repeat(64), clock, { ...signup, invite: db.invite() });
    db.setBinance(user.id, "a".repeat(32), "b".repeat(32));
    registry.get(user.id);
  }
  const service = registry.get(1)!;
  assert.equal(typeof await service.fresh(), "object");
  assert.equal(probes, 1);
  assert.equal(service.view.config?.checked, undefined);
  assert.equal(service.active, false);
  await service.inspect();
  service.command(arm);
  await new Promise(resolve => setImmediate(resolve));
  now += 6000; // Initial socket grace period has elapsed.
  await service.tick();
  assert.deepEqual(registry.watches(), { total: 1, degraded: 1 });
  assert.throws(() => registry.connectionChanged(1), /active/);
  assert.equal(registry.get(1), service);
});

test("HTTP watch login masks credentials, validates briefing time and blocks changing a connection mid-watch", async t => {
  const db = open();
  const registry = new Registry(db, { mode: "demo" });
  const server = multi({ db, registry, vaultOwner: async () => "", agentAddress: () => "agent" }, "/unused", "http://127.0.0.1:4198");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); registry.close(); db.close(); });
  const port = (server.address() as { port: number }).port;
  const { request } = await import("node:http");
  const post = (path: string, input: unknown, token = "") => new Promise<any>((resolve, reject) => {
    const req = request("http://127.0.0.1:" + port + "/api/" + path, {
      method: "POST", headers: { host: "127.0.0.1:4198", "content-type": "application/json", authorization: "Bearer " + token },
    }, res => {
      let data = "";
      res.on("data", c => data += c).on("end", () => resolve(JSON.parse(data)));
    });
    req.on("error", reject);
    req.end(JSON.stringify(input));
  });
  const result = await post("watch/join", { key: credential, invite: db.invite() });
  assert.ok(result.token);
  assert.equal(result.me.owner, "");
  assert.equal(result.me.vault, "");
  assert.equal(result.me.agent, undefined);
  const { token } = await post("watch/login", { key: credential });
  assert.equal((await post("me/briefing", { at: "25:00" }, token)).error, "time");
  assert.equal((await post("me/briefing", { at: "09:30" }, token)).at, "09:30");
  const service = registry.get(result.me.id)!;
  service.command(arm);
  for (const path of ["me/phone", "me/phone/verify", "me/binance"])
    assert.equal((await post(path, {}, token)).error, "active");
  assert.equal(service.active, true);
  assert.equal(registry.get(result.me.id), service);
});
