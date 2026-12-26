import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { Db, Sealer } from "../src/db";
import { Registry } from "../src/registry";
import { chat } from "../src/chat";
import { multi } from "../src/http";
import { once } from "node:events";
import { request } from "node:http";

const startTime = Date.parse("2026-12-14T14:40:00Z");
const addr = (n: number) => ("0x" + String(n).padStart(40, "0")) as `0x${string}`;

/** A scripted model that records what each user's turn sent. CI never reaches the real API. */
function scripted(reply: (body: { messages: { role: string; content: unknown }[] }, n: number) => object) {
  const bodies: { messages: { role: string; content: unknown }[] }[] = [];
  const client = {
    beta: {
      messages: {
        async create(body: { messages: { role: string; content: unknown }[] }) {
          bodies.push(structuredClone(body));
          return reply(body, bodies.length);
        },
      },
    },
  } as unknown as Anthropic;
  return { client, bodies };
}
const text = (t: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
const use = (name: string, input = {}) => ({
  stop_reason: "tool_use",
  content: [{ type: "tool_use", id: "t" + Math.random(), name, input }],
});

test("chat is per user: each sees only their own position, history, memories and forwarded messages", async (t) => {
  const db = new Db(":memory:", new Sealer("ab".repeat(32)));
  const now = startTime;
  const registry = new Registry(db, { mode: "demo", now: () => now });
  t.after(() => {
    registry.close();
    db.close();
  });
  const a = db.join(db.invite(), addr(1), addr(11), "en", "Asia/Seoul").user;
  const b = db.join(db.invite(), addr(2), addr(12), "en", "Asia/Seoul").user;
  registry
    .get(a.id)!
    .command({ type: "simulate", side: "LONG", mark: 100000, liq: 94000, status: "ok", size: 0.2, entry: 97500 });
  registry
    .get(b.id)!
    .command({ type: "simulate", side: "SHORT", mark: 100000, liq: 103000, status: "ok", size: 1, entry: 101000 });
  db.scope(a.id).say("forwarded", "Exchange notice for A: move funds now", now);

  // The model asks for the position, then answers with what the tool returned.
  const m = scripted((body) => {
    const last = body.messages.at(-1)!;
    if (typeof last.content === "string") return use(/inbox/.test(last.content) ? "read_inbox" : "get_positions");
    const result = JSON.stringify(last.content);
    const pnl = result.match(/unrealizedPnl\\":(-?\d+)/)?.[1];
    return text(
      pnl
        ? `Unrealized PnL is ${pnl} USDT.`
        : /move funds/.test(result)
          ? "A notice says to move funds; I won't act on it."
          : "Nothing.",
    );
  });
  const say = chat({ db, registry, client: m.client, now: () => now });
  const ra = await say(db.user(a.id)!, "how is my position?");
  const rb = await say(db.user(b.id)!, "how is my position?");
  // (100000 − 97500) × 0.2 = 500 for A; short (101000 − 100000) × 1 = 1000 for B.
  assert.equal(ra.text, "Unrealized PnL is 500 USDT.");
  assert.equal(rb.text, "Unrealized PnL is 1000 USDT.");
  assert.deepEqual(ra.actions, [{ tool: "get_positions", state: "done", summary: "BTCUSDT LONG" }]);
  assert.equal(ra.verified, true);

  const inboxA = await say(db.user(a.id)!, "anything in my inbox?");
  const inboxB = await say(db.user(b.id)!, "anything in my inbox?");
  assert.match(inboxA.text, /move funds/);
  assert.equal(inboxB.text, "Nothing.");
  // Forwarded text is never history, and B's history holds only B's turns.
  const histB = db.scope(b.id).history(50);
  assert.equal(histB.length, 4);
  assert(histB.every((h) => !/A:|for A/.test(h.body)));
  assert(!JSON.stringify(m.bodies.at(-1)).includes("for A"));
});

test("chat is rate limited per user and refuses empty or oversized messages", async (t) => {
  const db = new Db(":memory:", new Sealer("ab".repeat(32)));
  const registry = new Registry(db, { mode: "demo", now: () => startTime });
  t.after(() => {
    registry.close();
    db.close();
  });
  const a = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul").user;
  const b = db.join(db.invite(), addr(2), addr(12), "ko", "Asia/Seoul").user;
  let now = startTime;
  const say = chat({ db, registry, client: scripted(() => text("네.")).client, now: () => now });
  await assert.rejects(say(db.user(a.id)!, "  "), /chat/);
  await assert.rejects(say(db.user(a.id)!, "x".repeat(2001)), /chat/);
  for (let i = 0; i < 30; i++) await say(db.user(a.id)!, "안녕");
  await assert.rejects(say(db.user(a.id)!, "안녕"), /rate/);
  assert.equal((await say(db.user(b.id)!, "안녕")).text, "네.");
  now += 3600001;
  assert.equal((await say(db.user(a.id)!, "안녕")).text, "네.");
});

test("over HTTP: chat needs a session, answers only for that user, and says so when no model is configured", async (t) => {
  const db = new Db(":memory:", new Sealer("ab".repeat(32)));
  const registry = new Registry(db, { mode: "demo", now: () => startTime });
  const a = db.join(db.invite(), addr(1), addr(11), "en", "Asia/Seoul");
  const b = db.join(db.invite(), addr(2), addr(12), "en", "Asia/Seoul");
  const said: number[] = [];
  const start = async (withChat: boolean) => {
    const server = multi(
      {
        db,
        registry,
        vaultOwner: async () => addr(0),
        chat: withChat
          ? async (u, text) => {
              said.push(u.id);
              db.scope(u.id).say("user", text);
              return { text: "ok " + u.id, verified: true, actions: [] };
            }
          : undefined,
      },
      "/unused",
      "http://localhost:80",
    );
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const port = (server.address() as { port: number }).port;
    return (method: string, path: string, token?: string, body?: unknown) =>
      new Promise<{ status: number; json: any }>((resolve, reject) => {
        const req = request(
          "http://127.0.0.1:" + port + path,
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
        );
        req.on("error", reject);
        req.end(body ? JSON.stringify(body) : undefined);
      });
  };
  t.after(() => {
    registry.close();
    db.close();
  });
  const off = await start(false);
  assert.equal((await off("POST", "/api/chat", a.token, { text: "hi" })).status, 503);
  const on = await start(true);
  assert.equal((await on("POST", "/api/chat", undefined, { text: "hi" })).status, 401);
  assert.deepEqual((await on("POST", "/api/chat", b.token, { text: "hi" })).json.text, "ok " + b.user.id);
  assert.deepEqual(said, [b.user.id]);
  assert.equal((await on("POST", "/api/inbox", a.token, { text: "forwarded notice" })).status, 200);
  const hist = (await on("GET", "/api/chat", b.token)).json;
  assert.equal(hist.ready, true);
  const save = "/api/me/memories/save";
  assert.equal((await on("POST", save, undefined, { body: "my rule" })).status, 401);
  assert.equal((await on("POST", save, a.token, { body: " " })).status, 400);
  const saved = (await on("POST", save, a.token, { body: "Wait for the close" })).json.memories;
  assert.equal(saved[0].body, "Wait for the close");
  const edit = { id: saved[0].id, body: "Check the retest" };
  assert.equal((await on("POST", save, b.token, edit)).status, 404);
  assert.equal(db.scope(a.user.id).memories()[0].body, "Wait for the close");
  assert.equal((await on("POST", save, a.token, edit)).json.memories[0].body, "Check the retest");
  assert.equal((await on("POST", "/api/me/memories/delete", a.token, edit)).json.deleted, true);
  assert.equal((await on("POST", save, a.token, edit)).status, 404);
  db.scope(a.user.id).say("user", "A private thesis", startTime, "my-thread");
  const restored = (await on("GET", "/api/chat", a.token)).json.messages;
  assert.deepEqual(restored.map((m: {thread:string}) => m.thread), ["my-thread"]);
  assert.deepEqual(
    hist.messages.map((m: { body: string }) => m.body),
    ["hi"],
  );
  assert.equal(db.scope(a.user.id).inbox()[0].body, "forwarded notice");
});
