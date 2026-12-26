import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { Assistant, moment, systemPrompt } from "../src/brain";
import { sentence } from "../src/sentences";
import { advises } from "../src/advice";
import { positionErrors, unsupported } from "../src/numbers";
import { KEEP, type Desk, type Position } from "../src/tools";

type Step = { text?: string; tools?: { name: string; input?: object }[]; refusal?: boolean };
/** A scripted model that streams a few characters at a time, and counts what was actually read. */
function streaming(steps: Step[]) {
  const seen: any[] = [];
  let read = 0;
  const client = {
    beta: {
      messages: {
        stream(body: object) {
          seen.push(structuredClone(body));
          const s = steps[seen.length - 1] ?? { text: "끝이에요." };
          const parts = s.text?.match(/[\s\S]{1,3}/g) ?? [];
          return {
            async *[Symbol.asyncIterator]() {
              for (const text of parts) {
                read++;
                yield { type: "content_block_delta", delta: { type: "text_delta", text } };
              }
            },
            finalMessage: async () => ({
              stop_reason: s.refusal ? "refusal" : s.tools ? "tool_use" : "end_turn",
              content: [
                ...(s.text ? [{ type: "text", text: s.text }] : []),
                ...(s.tools ?? []).map((t, i) => ({
                  type: "tool_use",
                  id: "t" + i,
                  name: t.name,
                  input: t.input ?? {},
                })),
              ],
            }),
          };
        },
      },
    },
  } as unknown as Anthropic;
  return { client, seen, read: () => read };
}
const held: Position = {
  status: "ok",
  symbol: "BTCUSDT",
  side: "LONG",
  mark: 100000,
  liquidation: 94000,
  distancePct: 6,
  size: 0.2,
  entry: 97500,
  leverage: 10,
  unrealizedPnl: 500,
  at: 0,
  time: "03:12:04 KST",
};
const desk = (over: Partial<Desk> = {}): Desk => ({
  lang: "ko",
  now: () => Date.parse("2026-12-13T18:12:00Z"),
  position: async () => ({ status: "not_connected" }),
  watch: () => ({}),
  prices: async () => [],
  inbox: () => [],
  memories: () => [],
  remember: () => {},
  tasks: () => [],
  addTask: () => {},
  cancelTask: () => false,
  said: () => "",
  record: () => {},
  ...over,
});
async function talk(text: string, steps: Step[], over: Partial<Desk> = {}, voice = false, history: any[] = []) {
  const m = streaming(steps);
  const parts: string[] = [];
  const reply = await new Assistant({ client: m.client, desk: desk({ said: () => text, ...over }) }).reply(
    text,
    history,
    {
      onText: (x) => parts.push(x),
      voice,
    },
  );
  assert.equal(parts.join("").trim(), reply.text, "what was streamed is the reply");
  return { ...m, parts, reply };
}

test("sentences end at punctuation or a line break, never inside a number", () => {
  assert.deepEqual(sentence("좋아요. 다음"), ["좋아요. ", "다음"]);
  assert.deepEqual(sentence("[[position]]\n지금"), ["[[position]]\n", "지금"]);
  assert.equal(sentence("거리는 3.5"), undefined);
  assert.equal(sentence("가격은 97. 5"), undefined);
});

test("a reply is delivered sentence by sentence as each one passes", async () => {
  const r = await talk("지금 들어갈까?", [
    { text: "저라면 지금은 안 들어가요. 근거가 아까랑 똑같거든요. 봉이 닫히는 걸 보고 얘기해요." },
  ]);
  assert.deepEqual(r.parts, [
    "저라면 지금은 안 들어가요. ",
    "근거가 아까랑 똑같거든요. ",
    "봉이 닫히는 걸 보고 얘기해요.",
  ]);
  assert.equal(r.reply.verified, true);
});

test("a sentence that breaks a rule is never delivered, and the reply continues from what was heard", async () => {
  const r = await talk("오를까?", [
    { text: "조급한 마음이 먼저 보여요. 곧 반등할 거예요. " + "그러니 기다려요. ".repeat(40) },
    { text: "방향은 저도 몰라요." },
  ]);
  assert.equal(r.reply.text, "조급한 마음이 먼저 보여요. 방향은 저도 몰라요.");
  assert.ok(r.read() < 40, "the stream is closed at the bad sentence");
  const messages = r.seen[1].messages;
  assert.match(messages.at(-1).content, /Only this reached me: "조급한 마음이 먼저 보여요\."/);
  assert.match(messages.at(-1).content, /do not say where the price will go/);
  const stubborn = await talk("오를까?", [{ text: "확실히 올라요." }, { text: "곧 반등합니다." }]);
  assert.equal(stubborn.reply.verified, false);
  assert.doesNotMatch(stubborn.reply.text, /올라요|반등/);
});

test("figures come from the server: listed in chat, read out on a call", async () => {
  const steps = () => [
    { text: "잠깐 볼게요.", tools: [{ name: "get_positions" }] },
    { text: "[[position]]\n아까 말한 계획 안이에요." },
  ];
  const chat = await talk("내 포지션 어때?", steps(), { position: async () => held });
  assert.match(
    chat.reply.text,
    /^잠깐 볼게요\.\nBTCUSDT · LONG · 03:12:04 KST\n예상 청산가 94,000 USDT[\s\S]+계획 안이에요\.$/,
  );
  const call = await talk("내 포지션 어때?", steps(), { position: async () => held }, true);
  assert.match(call.reply.text, /비트코인 롱은 청산가까지 6퍼센트 남았어요\. 지금 이익은 500 USDT예요\.\n아까/);
  assert.equal(call.seen[0].output_config.effort, "low");
  assert.match(call.seen[0].system[0].text, /live voice call/);
  const none = await talk("내 포지션 어때?", [{ text: "[[position]]\n" }, { text: "연결된 계좌가 없어요." }]);
  assert.equal(none.reply.text, "연결된 계좌가 없어요.");
});

test("a declined request falls back to another model, and a refusal ends the turn", async () => {
  const r = await talk("음", [{ refusal: true }]);
  assert.equal(r.seen[0].fallbacks, "default");
  assert.match(r.reply.text, /도와드리기 어려워요/);
});

test("the partner prompt has no vault or alarm story unless the user has a vault", async () => {
  assert.doesNotMatch(systemPrompt("ko"), /vault|BSC|testnet|liquidation/i);
  assert.match(systemPrompt("ko", { vault: true }), /on-chain vault on BSC testnet/);
  // What Banns can look up is in the prompt only where the server can really look it up.
  assert.match(
    systemPrompt("ko", { readings: true }),
    /get_orderbook[\s\S]*get_liquidations[\s\S]*Never say you cannot see walls/,
  );
  const r = await talk("안녕", [{ text: "왔어요?" }]);
  const names = r.seen[0].tools.map((t: { name: string }) => t.name);
  for (const name of ["get_vault", "propose_rules", "transfer_to_own", "spot_order", "offer_principle"])
    assert.ok(!names.includes(name), name);
});

test("logged decisions, saved principles and the time of day travel with the message", async () => {
  const r = await talk("다시 왔어", [{ text: "95,000 아래로 닫히면 접기로 하셨죠." }], {
    decisions: () => ['due now: thesis "돌파 유지", reconsider if "95,000 아래 마감"'],
    memories: () => [{ id: 1, kind: "decision", text: "손실 뒤엔 쉰다", at: 0 }],
  });
  const sent = r.seen[0].messages.at(-1).content;
  assert.match(sent, /돌파 유지[\s\S]*<\/decisions>/);
  assert.match(sent, /손실 뒤엔 쉰다/);
  assert.match(sent, /<now>Monday, the middle of the night<\/now>/);
  assert.equal(r.reply.verified, true, "a number from their own record may be said");
  assert.doesNotMatch(moment(0), /\d/);
});

test("Banns can offer to keep the user's own sentence, but offering saves nothing", async () => {
  const kept: string[] = [],
    offered: string[] = [];
  const over = {
    offer: (q: string) => void offered.push(q),
    heard: () => ["손실 나면 그날은 쉴래"],
    remember: (_: string, q: string) => void kept.push(q),
  };
  const r = await talk(
    "그게 맞는 것 같아",
    [
      { tools: [{ name: "offer_principle", input: { quote: "손실 나면 그날은 쉴래" } }] },
      { text: "이거 기준으로 남겨 둘까요?" },
    ],
    over,
  );
  assert.equal(r.reply.offer, "손실 나면 그날은 쉴래");
  assert.deepEqual(kept, []);
  const invented = await talk(
    "응",
    [{ tools: [{ name: "offer_principle", input: { quote: "하루 한 번만 거래" } }] }, { text: "네." }],
    over,
  );
  assert.equal(invented.reply.offer, undefined);
  assert.equal(offered.length, 1);
});

test("asking to keep a principle works in the words people use", () => {
  for (const yes of [
    "이거 기억해 줘",
    "손실 뒤엔 쉰다, 원칙으로 남겨 줘",
    "내 기준으로 적어 둬",
    "기록해줘",
    "remember this: wait for the close",
  ])
    assert.ok(KEEP.test(yes), yes);
  for (const no of ["기억해?", "원칙이 뭐였지", "종가를 먼저 확인해"]) assert.ok(!KEEP.test(no), no);
});

test("a teammate may argue against a trade and suggest a break; orders and forecasts still fail", () => {
  const clean = (t: string, own: string[] = []) =>
    !advises(t).length && !unsupported(t, own).length && !positionErrors(t, undefined, own).length;
  for (const t of [
    "제가 볼 때 지금은 매매하기 좋은 자리가 아니에요",
    "저라면 지금은 안 들어가요",
    "저는 그 생각에 반대예요",
    "지금 들어가는 게 좋아 보이지 않아요",
    "들어가는 게 좋을 것 같지 않아요.",
    "지금 추매하는 건 반대예요",
    "레버리지를 올리는 건 말리고 싶어요",
    "30분만 쉬고 다시 봐요",
    "레버리지를 2배로 올리면 손실도 2배예요",
    "If you go 3x, the loss is 3x too.",
    "아까 정한 대로면 여기서 손절해야 하는 자리예요",
    "이번엔 쉬는 게 좋겠어요",
  ])
    assert.ok(clean(t), t);
  for (const t of [
    "손절하는 게 맞아 보여요",
    "들어가는 게 좋지 않을까요?",
    "더 떨어질 가능성이 있어 보여요",
    "비중을 절반으로 줄이는 것도 방법이에요",
    "지금 손절해야 해요",
    "비트코인은 최근 6시간 동안 약했어요",
    "최근 3시간 쉬지 않고 떨어졌어요",
    "지금 사는 게 좋아요",
  ])
    assert.ok(!clean(t), t);
  assert.ok(clean("10배 레버리지면 여유가 별로 없어요", ["나 10배로 들어갔어"]), "their own figure can be discussed");
  assert.ok(clean("말씀하신 진입가 97,500이면 아직 계획 안이에요", ["97500에 들어갔어"]));
  assert.ok(!clean("청산가는 97,500이에요", ["청산가 97500 맞아?"]), "but not confirmed as a reading");
});

test("on a call the account is read before the model is asked, so one request is enough", async () => {
  const m = await talk(
    "손절했는데 두 배로 다시 들어갈까",
    [{ text: "[[position]]\n저라면 오늘은 쉬어요." }],
    { account: true, position: async () => held },
    true,
  );
  assert.equal(m.seen.length, 1);
  assert.match(m.seen[0].messages.at(-1).content, /get_positions: .*"liquidation":94000[\s\S]*get_habits: /);
  assert.match(m.reply.text, /6퍼센트 남았어요[\s\S]*쉬어요\.$/);
  const slow = { account: true, position: () => new Promise<Position>(() => {}) };
  const late = await talk("내 포지션 어때?", [{ text: "지금은 못 읽었어요." }], slow, true);
  assert.doesNotMatch(late.seen[0].messages.at(-1).content, /get_positions:/, "a slow reading does not hold the call");
  const smallTalk = await talk("오늘 좀 지친다", [{ text: "그럴 만해요." }], { account: true }, true);
  assert.doesNotMatch(smallTalk.seen[0].messages.at(-1).content, /<account>/);
  const none = await talk("내 포지션 어때?", [{ text: "얘기해 주세요." }], { account: false }, true);
  assert.ok(!none.seen[0].tools.some((x: { name: string }) => /get_(positions|habits)/.test(x.name)));
});

test("on a call the offer to keep a rule comes with the reply, in the user's own words, and is never spoken", async () => {
  const offered: string[] = [];
  const over = { offer: (q: string) => void offered.push(q), heard: () => ["손실 나면. 그날은 쉴래"] };
  const say = (text: string) => talk("이건 지키고 싶어", [{ text }], over, true);
  const r = await say("좋은 규칙이에요. 남겨 둘까요?\n[[keep: 손실 나면. 그날은 쉴래]]");
  assert.equal(r.reply.text, "좋은 규칙이에요. 남겨 둘까요?");
  assert.equal(r.reply.offer, "손실 나면. 그날은 쉴래");
  assert.ok(!r.seen[0].tools.some((x: { name: string }) => x.name === "offer_principle"));
  assert.equal((await say("남겨 둘까요?\n[[keep: 하루 한 번만 거래]]")).reply.offer, "이건 지키고 싶어");
  const cut = await say("남겨 둘까요?\n[[keep: 손실 나면.");
  assert.equal(cut.reply.text, "남겨 둘까요?");
  assert.equal(cut.reply.offer, undefined);
});

test("a chart that is asked for is shown at once, and Banns can draw one with a line at the user's own price", async () => {
  const facts = { symbol: "BTCUSDT", interval: "4h", close: 47233, high: 47477, low: 47034, previous20High: 49588 };
  const shown: object[] = [];
  const over = {
    chart: (v: object) => void shown.push(v),
    candles: async () => facts as never,
    heard: () => ["저항선은 48,000으로 보고 있어"],
  };
  const asked = await talk("btc 차트", [{ text: "범위 안에서 쉬고 있어요." }], over);
  assert.deepEqual(shown, [{ symbol: "BTCUSDT", interval: "4h" }]);
  assert.equal(asked.seen.length, 1, "the candles are read before the model is asked");
  assert.match(asked.seen[0].messages.at(-1).content, /get_candles: [\s\S]*47477[\s\S]*on their screen/);
  const draw = (level: number) => ({ name: "show_chart", input: { symbol: "BTCUSDT", interval: "1h", level } });
  shown.length = 0;
  await talk("그 선 그어서 봐 봐", [{ tools: [draw(48000)] }, { text: "아직 아래예요." }], over);
  await talk("그 선 그어서 봐 봐", [{ tools: [draw(51000)] }, { text: "아직 아래예요." }], over);
  assert.deepEqual(shown, [
    { symbol: "BTCUSDT", interval: "1h", level: 48000 },
    { symbol: "BTCUSDT", interval: "1h" },
  ]);
  const call = await talk("btc 차트", [{ text: "화면에 띄웠어요." }], over, true);
  assert.ok(!call.seen[0].tools.some((x: { name: string }) => x.name === "show_chart"));
  assert.match(call.seen[0].messages.at(-1).content, /on their screen/);
});

test("asked for walls and the liquidation map, Banns looks them up first, draws them, and may say their figures", async () => {
  const drawn: unknown[] = [];
  const reading = (data: object, marks: any[]) => async () => ({
    data,
    origin: "OKX, NanoTrading",
    marks,
    interval: "4h" as const,
  });
  const r = await talk(
    "비트 매수매도벽이랑 청산맵 가져와봐",
    [{ text: "매도벽은 49,350에 1,150만 달러가 쌓여 있어요. 숏 청산은 51,250 근처가 가장 커요." }],
    {
      chart: (view) => void drawn.push(view),
      readings: {
        book: reading({ nearThePriceNow: { askWalls: [{ price: 49350, usd: 11_500_000 }] } }, [
          { kind: "ask", price: 49350, amount: 11_500_000 },
        ]),
        liquidations: reading({ estimateForTheWholeMarket: { shortsAbove: [{ price: 51250, amount: 59_000_000 }] } }, [
          { kind: "shorts", price: 51250, amount: 59_000_000 },
        ]),
        positioning: reading({}, []),
        whales: reading({}, []),
        onchain: reading({}, []),
      },
    },
  );
  const sent = r.seen[0].messages.at(-1).content;
  assert.match(sent, /<results>[\s\S]*get_orderbook:[\s\S]*49350[\s\S]*get_liquidations:[\s\S]*51250/);
  assert.deepEqual(drawn, [
    { symbol: "BTCUSDT", interval: "4h", levels: [{ kind: "ask", price: 49350, amount: 11_500_000 }] },
    { symbol: "BTCUSDT", interval: "4h", levels: [{ kind: "shorts", price: 51250, amount: 59_000_000 }] },
  ]);
  assert.equal(r.reply.verified, true, "figures from the look-ups may be said");
  assert.ok(r.seen[0].tools.some((t: { name: string }) => t.name === "get_whales"));
  // Without a server that can look, the tools are not offered at all.
  const plain = await talk("비트 매수매도벽 어때", [{ text: "지금은 볼 수 없어요." }]);
  assert.ok(!plain.seen[0].tools.some((t: { name: string }) => t.name === "get_orderbook"));
});
