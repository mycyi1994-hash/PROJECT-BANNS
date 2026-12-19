import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { Db, Sealer } from "../src/db";
import { Registry } from "../src/registry";
import { multi } from "../src/http";
import { STUCK, Scheduler } from "../src/scheduler";
import { heartbeat } from "../src/heartbeat";

async function healthz(port: number) {
  const r = await fetch("http://127.0.0.1:" + port + "/healthz", { headers: { host: "localhost" } });
  return { status: r.status, json: await r.json() };
}

test("/healthz is server health: one user's broken watch is counted, not a 503; a stopped scheduler is", async (t) => {
  const db = new Db(":memory:", new Sealer("ab".repeat(32)));
  const registry = new Registry(db, { mode: "demo" });
  const scheduler = new Scheduler({ db, registry });
  const server = multi({ db, registry, scheduler, vaultOwner: async () => "0x" }, "/unused", "http://localhost:80");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    scheduler.stop();
    server.close();
  });
  const port = (server.address() as { port: number }).port;
  // Not started yet: nothing runs the night watches, so the server is not healthy.
  assert.equal((await healthz(port)).status, 503);
  scheduler.start(60000);
  // A user whose exchange key stopped working shows in the counts (and in their own app), never as an id.
  registry.watches = () => ({ total: 3, degraded: 1 });
  const ok = await healthz(port);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json, { ok: true, scheduler: true, watches: { total: 3, degraded: 1 } });
  // Every watch degraded at once is the server's problem (its IP, network or a shared credential).
  registry.watches = () => ({ total: 3, degraded: 3 });
  assert.equal((await healthz(port)).status, 503);
  registry.watches = () => ({ total: 3, degraded: 1 });
  scheduler.stop();
  assert.equal((await healthz(port)).status, 503);
});

test("the heartbeat pings while healthy, pings /fail when not, and refuses plain http", async () => {
  const sent: string[] = [];
  let healthy = true;
  const send = (async (u: URL) => {
    sent.push(String(u));
    return new Response("");
  }) as unknown as typeof fetch;
  const h = heartbeat("https://hc.example.com/ping/abc", async () => healthy, 3600000, send);
  await h.beat();
  healthy = false;
  await h.beat();
  // A check that throws (the server's own HTTP path is stuck) counts as unhealthy.
  const stuck = heartbeat("https://hc.example.com/ping/abc", () => Promise.reject(Error("timeout")), 3600000, send);
  await stuck.beat();
  h.stop();
  stuck.stop();
  assert.ok(sent.includes("https://hc.example.com/ping/abc"));
  assert.equal(sent.filter((s) => s === "https://hc.example.com/ping/abc/fail").length >= 2, true);
  assert.throws(() => heartbeat("http://hc.example.com/x", async () => true, 1000, send), /https/);
});

test("a scheduler pass stuck for more than five minutes is not alive", () => {
  const db = new Db(":memory:", new Sealer("ab".repeat(32)));
  const scheduler = new Scheduler({ db, registry: new Registry(db, { mode: "demo" }) });
  const s = scheduler as unknown as { every: number; running: boolean; beat: number };
  s.every = 20000;
  s.beat = 1_000_000;
  s.running = true;
  assert.equal(scheduler.alive(1_000_000 + 4 * 60_000), true);
  assert.equal(scheduler.alive(1_000_000 + STUCK + 1), false);
  s.running = false;
  assert.equal(scheduler.alive(1_000_000 + 59_000), true);
  assert.equal(scheduler.alive(1_000_000 + 61_000), false);
});
