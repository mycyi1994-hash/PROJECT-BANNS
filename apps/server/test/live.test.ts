import { voiceAgent } from "../src/voiceagent";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import type Anthropic from "@anthropic-ai/sdk";
import { Db, Sealer } from "../src/db";
import { Registry } from "../src/registry";
import { chat } from "../src/chat";
import { LiveVoice, spoken } from "../src/live";
import { multi, csp } from "../src/http";

const at = Date.parse("2026-12-14T14:40:00Z");
const secret = "s".repeat(40);

type Step = string | { tool: string; input?: object };
/** Streams scripted replies. At `<wait>` it stays open until the request is dropped. */
function model(steps: Step[]) {
  const seen: any[] = [];
  const client = {
    beta: {
      messages: {
        stream(body: object, opts?: { signal?: AbortSignal }) {
          seen.push(structuredClone(body));
          const s = steps[seen.length - 1] ?? "네.";
          const text = typeof s === "string" ? s : "";
          return {
            async *[Symbol.asyncIterator]() {
              for (const part of text.split(/(?<=\s)/)) {
                if (part.startsWith("<wait>")) {
                  await new Promise((_, no) => opts?.signal?.addEventListener("abort", () => no(Error("aborted"))));
                }
                yield { type: "content_block_delta", delta: { type: "text_delta", text: part } };
              }
            },
            finalMessage: async () =>
              typeof s === "string"
                ? { stop_reason: "end_turn", content: [{ type: "text", text: s }] }
                : {
                    stop_reason: "tool_use",
                    content: [{ type: "tool_use", id: "t1", name: s.tool, input: s.input ?? {} }],
                  },
          };
        },
      },
    },
  } as unknown as Anthropic;
  return { client, seen };
}

async function setup(t: TestContext, steps: Step[]) {
  const db = new Db(":memory:", new Sealer("ab".repeat(32)));
  const registry = new Registry(db, { mode: "shadow", now: () => at });
  const join = (tag: string) =>
    db.watchAccount("bw_" + tag.repeat(64), at, { invite: db.invite(), lang: "ko", tz: "Asia/Seoul" });
  const a = join("1"),
    b = join("2");
  const m = model(steps);
  const talk = chat({ db, registry, client: m.client, discussionOnly: true, now: () => at });
  const asked: { url: string; key: string }[] = [];
  const live = new LiveVoice({
    db,
    chat: talk,
    now: () => at,
    config: { key: "el-key", agent: "agent_1", secret, voice: "v1" },
    acting: 300,
    fetcher: async (url, init) => {
      asked.push({ url: String(url), key: String((init?.headers as Record<string, string>)["xi-api-key"]) });
      if (String(url).includes("/text-to-speech/")) return new Response("mp3");
      return Response.json({ signed_url: "wss://api.elevenlabs.io/v1/convai/conversation?token=x" });
    },
  });
  const server = multi(
    { db, registry, vaultOwner: async () => "0x0" as any, chat: talk, live },
    "/unused",
    "http://localhost:80",
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    live.close();
    server.closeAllConnections();
    server.close();
    registry.close();
    db.close();
  });
  const port = (server.address() as { port: number }).port;
  const post = (path: string, token: string, body: object, headers: object = {}, cut?: (seen: string) => boolean) =>
    new Promise<{ status: number; type: string; body: string }>((resolve, reject) => {
      const req = request(
        "http://127.0.0.1:" + port + path,
        {
          method: "POST",
          headers: {
            host: "localhost",
            "content-type": "application/json",
            authorization: "Bearer " + token,
            ...headers,
          },
        },
        (res) => {
          let data = "";
          const end = () => resolve({ status: res.statusCode!, type: String(res.headers["content-type"]), body: data });
          res
            .setEncoding("utf8")
            .on("data", (c) => {
              data += c;
              if (cut?.(data)) {
                req.destroy();
                end();
              }
            })
            .on("end", end)
            .on("error", () => {});
        },
      );
      req.on("error", (e) => (cut ? undefined : reject(e)));
      req.end(JSON.stringify(body));
    });
  const say = (ticket: string, messages: object[], key = secret, cut?: (s: string) => boolean) =>
    post(
      "/v1/chat/completions",
      key,
      { model: "banns", stream: true, messages, elevenlabs_extra_body: { banns_ticket: ticket } },
      { host: "voice.example" },
      cut,
    );
  return { db, a, b, m, asked, post, say, live };
}
const events = (body: string) =>
  body
    .split("\n\n")
    .filter((x) => x.startsWith("data: {"))
    .map((x) => JSON.parse(x.slice(6)));
const heard = (body: string) =>
  events(body)
    .map((e) => e.choices[0].delta.content ?? "")
    .join("");
const settled = () => new Promise((r) => setTimeout(r, 40));

test("app chat streams each checked sentence, then the whole reply", async (t) => {
  const k = await setup(t, ["마음이 급해 보여요. 오늘은 쉬어도 돼요."]);
  const r = await k.post(
    "/api/chat",
    k.a.token,
    { text: "지금 들어갈까", thread: "t1" },
    { accept: "text/event-stream" },
  );
  assert.equal(r.type, "text/event-stream");
  const e = events(r.body);
  assert.deepEqual(e.slice(0, 2), [{ text: "마음이 급해 보여요. " }, { text: "오늘은 쉬어도 돼요." }]);
  assert.equal(e[2].reply.text, "마음이 급해 보여요. 오늘은 쉬어도 돼요.");
  assert.deepEqual(
    k.db
      .scope(k.a.user.id)
      .history(9, "t1")
      .map((x) => x.role),
    ["user", "assistant"],
  );
  const bad = await k.post("/api/chat", k.a.token, { text: " " }, { accept: "text/event-stream" });
  assert.equal(bad.status, 400);
});

test("a call answers as that user, keeps what was really heard, and is closed to everyone else", async (t) => {
  const k = await setup(t, ["그 얘기 이어서 해요.", "첫 문장이에요. <wait> 안 들릴 문장이에요.", "네, 듣고 있어요."]);
  const scope = k.db.scope(k.a.user.id);
  scope.say("user", "어제 손절했어", at, "t1");
  scope.planReflection("돌파가 유지된다", "종가가 다시 내려온다", at - 1, at - 1000);
  const open = await k.post("/api/voice/open", k.a.token, { thread: "t1" });
  const call = JSON.parse(open.body);
  assert.deepEqual(k.asked, [
    { url: "https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=agent_1", key: "el-key" },
  ]);
  assert.match(call.first, /돌파가 유지된다.*어떻게 됐어요/);
  assert.ok(!open.body.includes("el-key") && !open.body.includes(secret), "keys stay on the server");

  const system = { role: "system", content: "x" },
    first = { role: "assistant", content: call.first };
  assert.equal((await k.say(call.ticket, [system, first, { role: "user", content: "응" }], "wrong")).status, 401);
  assert.equal((await k.say("unknown", [system, first, { role: "user", content: "응" }])).status, 400);
  const u1 = { role: "user", content: "종가가 내려왔어" };
  const r1 = await k.say(call.ticket, [system, first, u1]);
  assert.equal(heard(r1.body), "그 얘기 이어서 해요.");
  assert.ok(r1.body.trimEnd().endsWith("data: [DONE]"));
  // The model sees the earlier chat, Banns' opening line and the logged decision, and no vault tools.
  const sent = JSON.stringify(k.m.seen[0].messages);
  for (const x of ["어제 손절했어", "어떻게 됐어요", "ready to look back on", "종가가 내려왔어"])
    assert.ok(sent.includes(x), x);

  // The user cuts in: the open request is dropped, and the next one carries only what was heard.
  const a1 = { role: "assistant", content: "그 얘기 이어서 해요." },
    u2 = { role: "user", content: "근데 말이야" };
  await k.say(call.ticket, [system, first, u1, a1, u2], secret, (x) => x.includes("첫 문장이에요"));
  await settled();
  const cut = { role: "assistant", content: "첫 문장이에요." },
    u3 = { role: "user", content: "아니 잠깐만" };
  await k.say(call.ticket, [system, first, u1, a1, u2, cut, u3]);
  assert.equal((await k.post("/api/voice/end", k.b.token, { ticket: call.ticket })).body, '{"ended":false}');
  assert.equal((await k.post("/api/voice/end", k.a.token, { ticket: call.ticket })).body, '{"ended":true}');
  assert.deepEqual(
    scope.history(20, "t1").map((x) => x.body),
    [
      "어제 손절했어",
      call.first,
      "종가가 내려왔어",
      "그 얘기 이어서 해요.",
      "근데 말이야",
      "첫 문장이에요.",
      "아니 잠깐만",
      "네, 듣고 있어요.",
    ],
  );
  assert.equal(k.db.scope(k.b.user.id).history(20).length, 0);
  assert.equal((await k.say(call.ticket, [u3])).status, 400, "an ended call answers nothing");
});

test("a guess at the user's sentence that ElevenLabs replaced is not kept", async (t) => {
  const k = await setup(t, ["네.", "아, 그 얘기군요."]);
  const call = JSON.parse((await k.post("/api/voice/open", k.a.token, { thread: "t2" })).body);
  const first = { role: "assistant", content: call.first };
  await k.say(call.ticket, [first, { role: "user", content: "나 지금" }]);
  await k.say(call.ticket, [first, { role: "user", content: "나 지금 롱 들어갔어" }]);
  k.live.end(call.ticket);
  assert.deepEqual(
    k.db
      .scope(k.a.user.id)
      .history(9, "t2")
      .map((x) => x.body),
    [call.first, "나 지금 롱 들어갔어", "아, 그 얘기군요."],
  );
});

test("a yes saves exactly the sentence Banns offered; anything else saves nothing", async (t) => {
  const offer = { tool: "offer_principle", input: { quote: "손실 난 날은 더 안 한다" } };
  const k = await setup(t, [offer, "기준으로 남겨 둘까요?", "남겨 뒀어요.", offer, "기준으로 남겨 둘까요?", "그래요."]);
  const via = async (text: string, thread: string) =>
    events((await k.post("/api/chat", k.a.token, { text, thread }, { accept: "text/event-stream" })).body).at(-1).reply;
  const scope = k.db.scope(k.a.user.id);
  const r = await via("손실 난 날은 더 안 한다", "a");
  assert.equal(r.offer, "손실 난 날은 더 안 한다");
  assert.equal(scope.memories().length, 0, "an offer is not a save");
  await via("응 남겨 줘", "a");
  assert.deepEqual(
    scope.memories().map((m) => m.body),
    ["손실 난 날은 더 안 한다"],
  );
  assert.match(JSON.stringify(k.m.seen[2].system), /They just agreed to keep/);
  scope.forgetMemory(Number(scope.memories()[0].id), at);
  await via("손실 난 날은 더 안 한다", "b");
  await via("응 근데 그건 아닌 것 같아", "b");
  assert.equal(scope.memories().length, 0);
});

test("on a call, a yes the user talks over saves nothing, and a later yes still counts", async (t) => {
  const offer = "기준으로 남겨 둘까요?\n[[keep: 손실 난 날은 더 안 한다]]";
  const k = await setup(t, [offer, "네. <wait> 남겨 뒀어요.", "남겨 뒀어요."]);
  const memories = () =>
    k.db
      .scope(k.a.user.id)
      .memories()
      .map((m) => m.body);
  const call = JSON.parse((await k.post("/api/voice/open", k.a.token, { thread: "t3" })).body);
  const base = [
    { role: "assistant", content: call.first },
    { role: "user", content: "손실 난 날은 더 안 한다" },
  ];
  assert.doesNotMatch(JSON.stringify(await k.say(call.ticket, base)), /keep|\[\[/, "the marker is never spoken");
  const next = [...base, { role: "assistant", content: "" }, { role: "user", content: "응" }];
  await k.say(call.ticket, next, secret, (x) => x.includes("네."));
  await settled();
  assert.deepEqual(memories(), []);
  await k.say(call.ticket, next);
  assert.deepEqual(memories(), ["손실 난 날은 더 안 한다"]);
  assert.ok(!JSON.stringify(k.m.seen).includes('"content":""'), "no empty message reaches the model");
});

test("Banns talks about the wallet the app describes, and opens with the order it stopped", async (t) => {
  const k = await setup(t, ["[[position]]\n아까 그 마음 얘기부터 해요.", "[[position]]"]);
  const holding = {
    coin: "BTC",
    side: "long",
    size: 0.012,
    entry: 46957,
    mark: 47200,
    leverage: 3,
    pnl: 2.9,
    stop: 46060,
  };
  const held = { coin: "ETH", side: "short", why: "잠깐만요. 손절한 지 3분 됐어요.", words: "만회해야 해" };
  const wallet = { holdings: [holding], trades: [], held };
  const open = JSON.parse((await k.post("/api/voice/open", k.a.token, { thread: "w1", wallet })).body);
  assert.equal(open.first, "네, 얘기해요. 지금 어떤 마음이에요?");
  const said = (
    await k.say(open.ticket, [
      { role: "assistant", content: open.first },
      { role: "user", content: "내 포지션 어때" },
    ])
  ).body;
  assert.match(heard(said), /비트코인 롱, 46,957에 들어가서 지금 2.9 USDT 이익이에요. 손절은 46,060에/);
  const asked = JSON.stringify(k.m.seen[0]);
  assert.ok(asked.includes("만회해야 해") && asked.includes("ETH, short"));
  // It follows the position during the call, and only for the person on it.
  const moved = { holdings: [{ ...holding, mark: 46500, pnl: -5.5 }], trades: [] };
  const follow = (token: string) => k.post("/api/voice/wallet", token, { ticket: open.ticket, wallet: moved });
  assert.deepEqual(JSON.parse((await follow(k.b.token)).body), { live: false });
  assert.deepEqual(JSON.parse((await follow(k.a.token)).body), { live: true });
  assert.match(heard((await k.say(open.ticket, [{ role: "user", content: "지금 포지션은" }])).body), /5.5 USDT 손실/);
  assert.equal((await k.post("/api/chat", k.a.token, { text: "안녕", wallet: { holdings: 1 } })).status, 400);
  const line = await k.post("/api/voice/line", k.a.token, { text: "잠깐만요." });
  assert.deepEqual([line.type, line.body], ["audio/mpeg", "mp3"]);
  assert.equal((await k.post("/api/voice/line", k.a.token, { text: "x".repeat(201) })).status, 400);
  assert.equal((await k.post("/api/voice/line", "bad", { text: "x" })).status, 401);
});

test("on a call a sentence acts at once: the app does it, and Banns says what the app found", async (t) => {
  const k = await setup(t, ["좋아요, 근거는 뭐예요?", "네, 얘기해요."]);
  const wallet = { holdings: [], trades: [] };
  const open = JSON.parse((await k.post("/api/voice/open", k.a.token, { thread: "act1", wallet })).body);
  const turns: object[] = [{ role: "assistant", content: open.first }];
  const say = async (words: string) => {
    turns.push({ role: "user", content: words });
    const reply = heard((await k.say(open.ticket, turns)).body);
    turns.push({ role: "assistant", content: reply });
    return reply;
  };
  const did = (token: string, d: object, w: object = wallet) =>
    k.post("/api/voice/did", token, { ticket: open.ticket, did: d, wallet: w });
  // No price of being wrong: the fixed question, without the model.
  assert.equal(await say("비트 롱 치고 싶어"), "어디까지 내려오면 틀린 거예요?");
  assert.equal(await say("46,000"), "얼마 넣을 거예요?");
  assert.equal(k.m.seen.length, 0);
  // Whole: the card is on their screen, and the model is told so.
  assert.equal(await say("200불 3배"), "좋아요, 근거는 뭐예요?");
  assert.ok(JSON.stringify(k.m.seen[0]).includes("as a card"));
  // "Send it": the reply waits for the app and says the exchange's own figures.
  const sending = say("응 넣어 줘");
  await settled();
  assert.deepEqual(
    JSON.parse((await did(k.b.token, { did: "sent", coin: "BTC", side: "long", price: 1, stop: 1 })).body),
    { live: false },
  );
  const holding = {
    coin: "BTC",
    side: "long",
    size: 0.012,
    entry: 46891,
    mark: 46891,
    leverage: 3,
    pnl: 0,
    stop: 46000,
  };
  await did(
    k.a.token,
    { did: "sent", coin: "BTC", side: "long", price: 46891.2, stop: 46000 },
    { holdings: [holding], trades: [] },
  );
  assert.equal(await sending, "넣었어요. BTC 롱, 46,891에 들어갔고 손절은 46,000이에요.");
  // Said again, nothing is sent again: it is ordinary talk.
  assert.equal(await say("넣어"), "네, 얘기해요.");
  // The app can answer before the question reaches here.
  await did(k.a.token, { did: "closed", coin: "BTC", pnl: -3.5 });
  assert.equal(await say("비트 정리해 줘"), "BTC 정리했어요. 3.5달러 잃었어요.");
  // Banns stepping in is said in the app's own reason; no answer in time is said as such.
  const held = say("이더 숏 100불 5배 손절 3,200").then(() => say("넣어"));
  await new Promise((r) => setTimeout(r, 120));
  await did(k.a.token, { did: "held", why: "잠깐만요. 방금 손절했어요." });
  assert.equal(await held, "잠깐만요. 방금 손절했어요. 쉴래요, 아니면 그래도 넣을래요?");
  assert.equal(await say("그래도 넣어"), "지금 처리하고 있어요. 화면에서 확인해 주세요.");
  assert.equal((await did(k.a.token, { did: "sent", coin: "btc" })).status, 400);
  // All of it is in the history as it was said.
  const kept = k.db
    .scope(k.a.user.id)
    .history(40, "act1")
    .map((m) => m.body);
  assert.ok(kept.includes("넣었어요. BTC 롱, 46,891에 들어갔고 손절은 46,000이에요.") && kept.includes("응 넣어 줘"));
});

test("without a wallet a call never acts", async (t) => {
  const k = await setup(t, ["그 마음부터 얘기해요."]);
  const open = JSON.parse((await k.post("/api/voice/open", k.a.token, { thread: "act2" })).body);
  const said = await k.say(open.ticket, [{ role: "user", content: "비트 롱 치고 싶어" }]);
  assert.equal(heard(said.body), "그 마음부터 얘기해요.");
});

test("voice settings: a short secret is refused and the page may reach ElevenLabs only when calls are on", () => {
  assert.throws(
    () => new LiveVoice({ db: {} as Db, chat: {} as any, config: { key: "k", agent: "a", secret: "short" } }),
    /32/,
  );
  assert.doesNotMatch(csp("<html></html>"), /elevenlabs/);
  assert.match(csp("<html></html>", true), /connect-src [^;]*wss:\/\/api\.elevenlabs\.io/);
  assert.deepEqual(
    spoken([
      { role: "system", content: "s" },
      { role: "user", content: [{ type: "text", text: " 안녕 " }] },
    ]),
    [{ role: "user", text: "안녕" }],
  );
  assert.throws(() => spoken("x"), /chat/);
});

test("on the partner server a connected account's own position is discussed, and none is ever made up", async (t) => {
  const reading = {
    side: "LONG" as const,
    mark: 100000,
    liq: 94000,
    at,
    size: 0.2,
    entry: 97500,
    leverage: 10,
    pnl: 500,
  };
  const db = new Db(":memory:", new Sealer("ab".repeat(32)));
  const registry = new Registry(db, {
    mode: "shadow",
    now: () => at,
    feed: () => ({ start() {}, stop() {}, inspect: async () => reading, read: async () => reading }) as never,
  });
  t.after(() => {
    registry.close();
    db.close();
  });
  const m = model([{ tool: "get_positions" }, "네, 봤어요.", "연결이 안 돼 있어요."]);
  const talk = chat({ db, registry, client: m.client, discussionOnly: true, now: () => at });
  const join = (tag: string) =>
    db.watchAccount("bw_" + tag.repeat(64), at, { invite: db.invite(), lang: "ko", tz: "Asia/Seoul" }).user.id;
  const a = join("1"),
    b = join("2");
  db.setBinance(a, "k".repeat(32), "s".repeat(32));
  for (const id of [a, b]) await talk(db.user(id)!, "내 포지션 어때?", "t", undefined, { onText() {} });
  const result = (i: number) => JSON.stringify(m.seen[i].messages.at(-1).content);
  assert.match(result(1), /94000|94,000/);
  assert.match(result(2), /No exchange account is connected/);
  assert.doesNotMatch(result(2), /94000|94,000/);
  assert.ok(!m.seen[2].tools.some((x: { name: string }) => x.name === "get_positions"));
});

test("the ElevenLabs agent is made to use only this server's words, or pointed at its new address", async () => {
  const setup = { key: "el-key", origin: "https://b.example.com", secret: "s".repeat(64), voice: "voice12345" };
  const sent: { path: string; method: string; body: any }[] = [];
  const service = (async (url: string, init: RequestInit) => {
    const path = url.replace("https://api.elevenlabs.io/v1/convai/", "");
    sent.push({ path, method: init.method!, body: init.body && JSON.parse(String(init.body)) });
    return Response.json(
      path === "secrets"
        ? { secret_id: "sec_1" }
        : path === "agents/create"
          ? { agent_id: "agent_new12345" }
          : {
              conversation_config: { agent: { prompt: { custom_llm: { url: "https://old/v1", model_id: "banns" } } } },
            },
    );
  }) as typeof fetch;
  assert.equal(await voiceAgent(setup, service), "agent_new12345");
  const { conversation_config: c, platform_settings: p } = sent[1].body;
  assert.deepEqual(c.agent.prompt.custom_llm, {
    url: "https://b.example.com/v1",
    model_id: "banns",
    api_key: { secret_id: "sec_1" },
  });
  assert.equal(c.agent.prompt.backup_llm_config.preference, "disabled");
  assert.equal(c.conversation.max_duration_seconds, 1800);
  assert.equal(p.auth.enable_auth, true);
  assert.equal(p.overrides.custom_llm_extra_body, true);
  assert.ok(!JSON.stringify(sent[1].body).includes(setup.secret), "the secret is stored, not written in the agent");
  sent.length = 0;
  assert.equal(await voiceAgent({ ...setup, agent: "agent_old12345" }, service), "agent_old12345");
  assert.deepEqual(
    sent.map((x) => x.method),
    ["GET", "PATCH", "GET"],
  );
  assert.equal(sent[1].body.conversation_config.agent.prompt.custom_llm.url, "https://b.example.com/v1");
  const refused = (async () => new Response("no " + setup.secret, { status: 422 })) as typeof fetch;
  await assert.rejects(voiceAgent(setup, refused), (e: Error) => /422/.test(e.message) && !e.message.includes("ssss"));
});

test("Korean is answered in Korean even when the app is set to English", async (t) => {
  const k = await setup(t, ["네.", "Okay.", "네."]);
  k.db.setLang(k.a.user.id, "en");
  const asked = () => /Reply in (Korean|English)/.exec(JSON.stringify(k.m.seen.at(-1)!.system))?.[1];
  const say = (text: string) => k.post("/api/chat", k.a.token, { text, thread: "l" }, { accept: "text/event-stream" });
  await say("지금 들어가도 될까?");
  assert.equal(asked(), "Korean");
  await say("Should I wait for the close?");
  assert.equal(asked(), "English");
});
