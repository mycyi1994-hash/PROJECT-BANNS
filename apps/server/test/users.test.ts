import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { Db, Sealer } from "../src/db";
import { Registry } from "../src/registry";
import { multi } from "../src/http";
import { chainOwner, joinMessage, loginMessage, verifyJoin, verifyLogin } from "../src/join";
import type { Dial, Phone, WatchService } from "../src/service";
import type { Carrier } from "../src/phone";
import { AgentKeys } from "@banns/agent/keys";

const KEY = "ab".repeat(32);
const startTime = Date.parse("2026-12-14T14:40:00Z");
const db0 = () => new Db(":memory:", new Sealer(KEY));
const addr = (n: number) => ("0x" + String(n).padStart(40, "0")) as `0x${string}`;

class FakeCarrier implements Phone {
  calls: Dial[] = [];
  constructor(readonly to: string) {}
  get suffix() {
    return this.to.slice(-4);
  }
  async dial(call: Dial) {
    this.calls.push(call);
  }
  speak() {}
  hangup() {}
  attach(_s: WatchService) {}
}

test("every table is scoped to one user, and deleting a user removes only their rows", () => {
  const db = db0();
  const a = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul").user;
  const b = db.join(db.invite(), addr(2), addr(12), "en", "Asia/Seoul").user;
  const A = db.scope(a.id),
    B = db.scope(b.id);
  A.remember("goal", "A goal", "user");
  A.say("user", "A message");
  A.act("transfer_to_own", { amount: 1 }, "allow", 1);
  A.dialed(7, 100);
  A.ack(7, 120, 100, 99, 0.01);
  A.addTask("morning_brief", {}, 1);
  A.writeWatch('{"who":"A"}');
  B.writeWatch('{"who":"B"}');
  for (const list of [B.memories(), B.messages(), B.actions(), B.calls(), B.acks()]) assert.equal(list.length, 0);
  // Each user starts with only their own default morning brief.
  assert.deepEqual(
    B.tasks().map((t) => t.kind),
    ["morning_brief"],
  );
  assert.equal(B.readWatch(), '{"who":"B"}');
  const memoryOfA = Number(A.memories()[0].id);
  assert.equal(B.forgetMemory(memoryOfA), false, "B cannot delete A's memory");
  assert.equal(A.memories().length, 1);
  db.forget(a.id);
  const left = (t: string) => Number(db.sql.prepare("SELECT COUNT(*) AS n FROM " + t).get()!.n);
  for (const t of ["memories", "messages", "actions", "calls", "acks"]) assert.equal(left(t), 0, t);
  assert.deepEqual(B.tasks().length, left("tasks"), "only B's own default brief is left");
  assert.equal(left("watch"), 1);
  assert.equal(B.readWatch(), '{"who":"B"}');
  db.close();
});

test("tokens map to exactly one user; phone and exchange keys are sealed per user", () => {
  const db = db0();
  const a = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul");
  const b = db.join(db.invite(), addr(2), addr(12), "ko", "Asia/Seoul");
  assert.equal(db.byToken(a.token)!.id, a.user.id);
  assert.equal(db.byToken(b.token)!.id, b.user.id);
  assert.equal(db.byToken("x" + a.token), undefined);
  assert.equal(db.byToken(""), undefined);
  db.setPhone(a.user.id, "+821012345678");
  db.setBinance(a.user.id, "K".repeat(64), "S".repeat(64));
  const raw = db.sql.prepare("SELECT phone, binance, token_hash FROM users WHERE id=?").get(a.user.id)!;
  assert.doesNotMatch(JSON.stringify(raw), /821012345678|KKKK|SSSS/);
  assert.doesNotMatch(JSON.stringify(raw), new RegExp(a.token));
  assert.equal(db.user(a.user.id)!.phone, "+821012345678");
  assert.equal(db.user(b.user.id)!.phone, undefined);
  // A sealed value copied into another user's row does not open there.
  db.sql.prepare("UPDATE users SET phone=? WHERE id=?").run(String(raw.phone), b.user.id);
  assert.throws(() => db.user(b.user.id));
  assert.throws(() => db.setPhone(a.user.id, "01012345678"), /phone/);
  assert.throws(() => new Sealer("short"));
  db.close();
});

test("an invite works once, and one vault or owner links to one user only", () => {
  const db = db0();
  const code = db.invite();
  db.join(code, addr(1), addr(11), "ko", "Asia/Seoul");
  assert.throws(() => db.join(code, addr(2), addr(12), "ko", "Asia/Seoul"), /invite/);
  assert.throws(() => db.join(db.invite(), addr(3), addr(11), "ko", "Asia/Seoul"), /taken/);
  assert.throws(() => db.join(db.invite(), addr(1), addr(13), "ko", "Asia/Seoul"), /taken/);
  assert.equal(db.users().length, 1);
  db.close();
});

test("sign-up needs the vault owner's signature, a fresh timestamp and the vault naming that owner", async () => {
  const owner = privateKeyToAccount(generatePrivateKey());
  const stranger = privateKeyToAccount(generatePrivateKey());
  const vault = addr(42);
  const invite = "invite-code-123";
  const issued = new Date(startTime).toISOString();
  const owners = new Map([[vault.toLowerCase(), owner.address]]);
  const vaultOwner = async (v: string) => owners.get(v.toLowerCase()) ?? addr(0);
  const site = "banns.example";
  const sites = [site];
  const sign = (who = owner, msg = joinMessage(vault, invite, issued, site)) => who.signMessage({ message: msg });
  const ok = await verifyJoin(
    { invite, owner: owner.address, vault, issued, site, signature: await sign() },
    vaultOwner,
    startTime,
    sites,
  );
  assert.equal(ok.owner, owner.address);
  // Someone else signs, claiming the owner's address.
  await assert.rejects(
    verifyJoin(
      { invite, owner: owner.address, vault, issued, site, signature: await sign(stranger) },
      vaultOwner,
      startTime,
      sites,
    ),
    /signature/,
  );
  // A real signature from a wallet that does not own the vault.
  await assert.rejects(
    verifyJoin(
      { invite, owner: stranger.address, vault, issued, site, signature: await sign(stranger) },
      vaultOwner,
      startTime,
      sites,
    ),
    /owner/,
  );
  // Replayed later than the 10-minute window, or signed for a different invite.
  await assert.rejects(
    verifyJoin(
      { invite, owner: owner.address, vault, issued, site, signature: await sign() },
      vaultOwner,
      startTime + 11 * 60000,
      sites,
    ),
    /join/,
  );
  await assert.rejects(
    verifyJoin(
      { invite: "other-invite-1", owner: owner.address, vault, issued, site, signature: await sign() },
      vaultOwner,
      startTime,
      sites,
    ),
    /signature/,
  );
  // Signed on another site: that site's name is in the text, and this server answers only to its own.
  const elsewhere = await sign(owner, joinMessage(vault, invite, issued, "evil.example"));
  await assert.rejects(
    verifyJoin(
      { invite, owner: owner.address, vault, issued, site: "evil.example", signature: elsewhere },
      vaultOwner,
      startTime,
      sites,
    ),
    /join/,
  );
  await assert.rejects(
    verifyJoin(
      { invite, owner: owner.address, vault, issued, site, signature: elsewhere },
      vaultOwner,
      startTime,
      sites,
    ),
    /signature/,
  );
  // Signing in later: the same wallet and vault, no invite, and a sign-up signature does not work as one.
  const login = { owner: owner.address, vault, issued, site };
  const signedIn = await sign(owner, loginMessage(vault, issued, site));
  assert.equal((await verifyLogin({ ...login, signature: signedIn }, vaultOwner, startTime, sites)).vault, vault);
  await assert.rejects(verifyLogin({ ...login, signature: await sign() }, vaultOwner, startTime, sites), /signature/);
});

test("vault owners are read only from BSC testnet; any other chain is refused before the read", async () => {
  const owner = addr(7);
  const seen: string[] = [];
  const rpc = (chain: string) =>
    (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      const one = Array.isArray(body) ? body[0] : body;
      seen.push(one.method);
      const result = one.method === "eth_chainId" ? chain : "0x" + owner.slice(2).padStart(64, "0");
      const reply = { jsonrpc: "2.0", id: one.id, result };
      return new Response(JSON.stringify(Array.isArray(body) ? [reply] : reply));
    }) as typeof fetch;
  for (const chain of ["0x38", "0x1", "0x2105"]) {
    seen.length = 0;
    await assert.rejects(chainOwner("http://rpc", rpc(chain))(addr(9)), /not BSC testnet/);
    assert.deepEqual(seen, ["eth_chainId"]);
  }
  seen.length = 0;
  const read = chainOwner("http://rpc", rpc("0x61"));
  assert.equal(await read(addr(9)), owner);
  await read(addr(9));
  assert.deepEqual(seen, ["eth_chainId", "eth_call", "eth_call"]);
});

test("two users on one server: separate watches, separate calls, separate settings, separate agents", async () => {
  const db = db0();
  let now = startTime;
  const carriers = new Map<number, FakeCarrier>();
  const registry = new Registry(db, {
    mode: "rehearsal",
    carrier: (u) => {
      const c = new FakeCarrier(u.phone!);
      carriers.set(u.id, c);
      return c as unknown as Carrier;
    },
    now: () => now,
  });
  const owners = new Map<string, string>();
  const keys = new AgentKeys("0x" + "33".repeat(32), "bsc-testnet");
  const server = multi(
    {
      db,
      registry,
      vaultOwner: async (v) => owners.get(v.toLowerCase())!,
      agentAddress: (id) => keys.address(id),
      now: () => now,
    },
    "/unused",
    "http://localhost:80",
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const a = server.address();
  assert(a && typeof a !== "string");
  const call = (method: string, path: string, token?: string, body?: unknown) =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const req = request(
        "http://127.0.0.1:" + a.port + path,
        {
          method,
          headers: {
            host: "localhost",
            ...(token ? { authorization: "Bearer " + token } : {}),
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
  async function signUp(n: number) {
    const owner = privateKeyToAccount(generatePrivateKey());
    const vault = addr(100 + n);
    owners.set(vault.toLowerCase(), owner.address);
    const invite = db.invite();
    const issued = new Date(now).toISOString();
    const signature = await owner.signMessage({ message: joinMessage(vault, invite, issued, "localhost") });
    const r = await call("POST", "/api/join", undefined, {
      invite,
      owner: owner.address,
      vault,
      issued,
      site: "localhost",
      signature,
      lang: "en",
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return { ...(r.json as { token: string; me: { id: number; agent: string; missing: string[] } }), owner, vault };
  }
  try {
    const A = await signUp(1),
      B = await signUp(2);
    assert.notEqual(A.me.agent, B.me.agent, "each user has their own agent key");
    assert.deepEqual(A.me.missing, ["phone"]);
    assert.equal((await call("GET", "/api/night/state", A.token)).status, 409, "no watch before a phone number");
    assert.equal((await call("GET", "/api/night/state")).status, 401);
    assert.equal((await call("GET", "/api/me", "not-a-token")).status, 401);
    assert.equal((await call("POST", "/api/me/phone", A.token, { phone: "+821011112222" })).status, 200);
    assert.equal((await call("POST", "/api/me/phone", B.token, { phone: "+821033334444" })).status, 200);
    assert.equal((await call("GET", "/api/me", A.token)).json.phone, "2222");
    // A arms with a 3% limit, B with 1%.
    const arm = { type: "arm", end: "07:00", delay: 15, consent: true, backup: true, lang: "en", arm: "dialog" };
    assert.equal((await call("POST", "/api/night/action", A.token, { ...arm, threshold: 3 })).status, 200);
    assert.equal((await call("POST", "/api/night/action", B.token, { ...arm, threshold: 1 })).status, 200);
    now += 1000;
    // Only A's position moves to 2% from liquidation: inside A's limit, outside B's.
    const breach = { type: "simulate", side: "LONG", mark: 100000, liq: 98000, status: "ok" };
    await call("POST", "/api/night/action", A.token, breach);
    for (let i = 0; i < 25; i++) {
      now += 1000;
      await registry.get(A.me.id)!.tick();
      await registry.get(B.me.id)!.tick();
    }
    const ca = carriers.get(A.me.id)!,
      cb = carriers.get(B.me.id)!;
    assert.equal(ca.calls.length, 1, "A is called");
    assert.equal(cb.calls.length, 0, "B is not");
    assert.equal(ca.to, "+821011112222");
    assert.equal(db.scope(A.me.id).calls().length, 1, "A's call history");
    assert.equal(db.scope(B.me.id).calls().length, 0, "B's call history stays empty");
    const viewA = (await call("GET", "/api/night/state", A.token)).json;
    const viewB = (await call("GET", "/api/night/state", B.token)).json;
    assert.equal(viewA.state.rule.threshold, 3);
    assert.equal(viewB.state.rule.threshold, 1);
    assert.ok(viewA.state.records.length >= 1);
    assert.equal(viewB.state.records.length, 0);
    assert.doesNotMatch(JSON.stringify(viewB), /2222|1111/);
    // B leaves: B's rows go, A keeps watching.
    assert.equal((await call("POST", "/api/me/forget", B.token, {})).status, 200);
    assert.equal((await call("GET", "/api/me", B.token)).status, 401);
    // A signs out: the old token stops working. Signing in with the wallet gives a new one.
    assert.equal((await call("POST", "/api/me/logout", A.token, {})).status, 200);
    assert.equal((await call("GET", "/api/me", A.token)).status, 401);
    const issued = new Date(now).toISOString();
    const login = { owner: A.owner.address, vault: A.vault, issued, site: "localhost" };
    const wrong = await B.owner.signMessage({ message: loginMessage(A.vault, issued, "localhost") });
    assert.equal((await call("POST", "/api/login", undefined, { ...login, signature: wrong })).status, 400);
    const signature = await A.owner.signMessage({ message: loginMessage(A.vault, issued, "localhost") });
    const again = await call("POST", "/api/login", undefined, { ...login, signature });
    assert.equal(again.status, 200);
    assert.equal(again.json.me.id, A.me.id);
    A.token = again.json.token;
    assert.equal((await call("GET", "/api/me", A.token)).status, 200);
    // Sessions end on their own after 30 days.
    now += 30 * 86400000;
    assert.equal((await call("GET", "/api/me", A.token)).status, 401);
    const late = new Date(now).toISOString();
    const relog = await call("POST", "/api/login", undefined, {
      ...login,
      issued: late,
      signature: await A.owner.signMessage({ message: loginMessage(A.vault, late, "localhost") }),
    });
    A.token = relog.json.token;
    assert.equal((await call("GET", "/api/me", A.token)).status, 200);
    assert.equal((await call("GET", "/api/night/state", A.token)).status, 200);
    assert.deepEqual(db.users(), [A.me.id]);
  } finally {
    server.closeAllConnections();
    server.close();
    registry.close();
    db.close();
  }
});

test("after a restart, each user's armed watch resumes from their own row", (t) => {
  const db = db0();
  let now = startTime;
  const make = () => new Registry(db, { mode: "demo", now: () => now });
  const ids = [1, 2].map((n) => db.join(db.invite(), addr(n), addr(10 + n), "en", "Asia/Seoul").user.id);
  const first = make();
  t.after(() => first.close());
  first
    .get(ids[0])!
    .command({ type: "arm", threshold: 2, end: "07:00", delay: 30, consent: true, backup: true, lang: "en", arm: "dialog" });
  first.close();
  now += 2000;
  const second = make();
  t.after(() => {
    second.close();
    db.close();
  });
  second.resume();
  assert.equal(second.get(ids[0])!.view.state.rule.threshold, 2);
  assert.equal(second.get(ids[0])!.view.state.active, true);
  assert.equal(second.get(ids[1])!.view.state.active, false);
});

test("an acknowledgment is kept in the user's own acks table with the reading they saw", async (t) => {
  const db = db0();
  let now = startTime;
  const registry = new Registry(db, { mode: "demo", now: () => now });
  t.after(() => {
    registry.close();
    db.close();
  });
  const [a, b] = [1, 2].map((n) => db.join(db.invite(), addr(n), addr(10 + n), "en", "Asia/Seoul").user.id);
  const watch = registry.get(a)!;
  watch.command({ type: "arm", threshold: 3, end: "07:00", delay: 15, consent: true, backup: true, lang: "en", arm: "dialog" });
  watch.command({ type: "simulate", side: "LONG", mark: 100000, liq: 98000, status: "ok" });
  now += 1000;
  await watch.tick();
  const id = watch.view.state.open!;
  watch.command({ type: "ack", id });
  watch.command({ type: "ack", id });
  const rows = db.scope(a).acks() as { incident: number; mark: number; liq: number; distance: number }[];
  assert.equal(rows.length, 1, "a repeated acknowledgment is not stored twice");
  assert.deepEqual([rows[0].incident, rows[0].mark, rows[0].liq, rows[0].distance], [id, 100000, 98000, 2]);
  assert.equal(db.scope(b).acks().length, 0);
});
