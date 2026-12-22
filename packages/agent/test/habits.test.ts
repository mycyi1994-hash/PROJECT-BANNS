import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { habits, roundTrips, MIN_TRADES, type ClosedTrade, type Fill } from "../src/habits";
import { talk } from "../src/talk";
import { suggest, template, type BriefFacts } from "../src/brief";
import { Assistant } from "../src/brain";
import type { Desk } from "../src/tools";

const MIN = 60000;
// 2026-12-10 10:00 KST.
const T0 = Date.parse("2026-12-10T01:00:00Z");
const fill = (
  min: number,
  side: "BUY" | "SELL",
  qty: number,
  price: number,
  realizedPnl = 0,
  commission = 0,
): Fill => ({
  symbol: "BTCUSDT",
  side,
  qty,
  price,
  realizedPnl,
  commission,
  time: T0 + min * MIN,
});

test("fills become closed trades: scaling in, partial exits, a flip, fees, and an open position left out", () => {
  const trades = roundTrips([
    fill(0, "BUY", 0.1, 100000, 0, 4),
    fill(5, "BUY", 0.1, 98000, 0, 4),
    fill(30, "SELL", 0.1, 101000, 200, 4),
    fill(40, "SELL", 0.1, 102000, 300, 4),
    // A sell of 0.3 from flat opens a short; a buy of 0.5 closes it and opens a 0.2 long.
    fill(60, "SELL", 0.3, 103000, 0, 6),
    fill(90, "BUY", 0.5, 104000, -300, 10),
  ]);
  assert.equal(trades.length, 2);
  const [long, short] = trades;
  assert.equal(long.side, "long");
  assert.equal(long.size, 0.2);
  assert.equal(long.entry, 99000);
  assert.equal(long.exit, 101500);
  assert.equal(long.pnl, 500 - 16);
  assert.equal(long.closedAt - long.openedAt, 40 * MIN);
  assert.equal(short.side, "short");
  assert.equal(short.size, 0.3);
  assert.equal(short.exit, 104000);
  // The closing fill's fee is split by quantity: 0.3 of 0.5 belongs to the short.
  assert.equal(short.pnl, -300 - 6 - 6);
});

test("a position opened before the first fill read is left out, not counted as a trade the other way", () => {
  const trades = roundTrips([
    // Closing fills of a long opened before the 30 days: realized P&L, but no opening fill was read.
    fill(0, "SELL", 0.1, 100000, 150),
    fill(3, "SELL", 0.1, 100500, 200),
    // Then a fresh long, opened and closed inside the window.
    fill(10, "BUY", 0.2, 99000),
    fill(20, "SELL", 0.2, 99500, 100),
  ]);
  assert.equal(trades.length, 1);
  assert.equal(trades[0].side, "long");
  assert.equal(trades[0].size, 0.2);
  assert.equal(trades[0].pnl, 100);
});

test("with the size held now, a position from before the window is followed through adds and break-even closes", () => {
  const fills = [
    // A 0.3 long opened before the window: 0.1 added inside it, then all 0.4 closed.
    fill(0, "BUY", 0.1, 99000),
    fill(5, "SELL", 0.4, 100000, 2000),
    // A real round trip that closes at exactly break-even, then one more.
    fill(10, "BUY", 0.2, 99000),
    fill(20, "SELL", 0.2, 99000, 0),
    fill(30, "SELL", 0.1, 99000),
    fill(40, "BUY", 0.1, 98000, 100),
  ];
  // Flat now: the window started at +0.3.
  const trades = roundTrips(fills, { BTCUSDT: 0 });
  assert.equal(trades.length, 2);
  assert.deepEqual(
    trades.map((t) => [t.side, t.size, t.pnl]),
    [
      ["long", 0.2, 0],
      ["short", 0.1, 100],
    ],
  );
  // A flip out of the earlier position opens a real trade with the rest.
  const flip = roundTrips([fill(0, "SELL", 0.5, 100000, 300), fill(10, "BUY", 0.2, 99000, 200)], { BTCUSDT: 0 });
  assert.deepEqual(
    flip.map((t) => [t.side, t.size]),
    [["short", 0.2]],
  );
});

/** A trade opened `at` minutes after T0, held `hold` minutes, with `pnl` on `notional`. */
const trade = (at: number, hold: number, pnl: number, notional = 1000): ClosedTrade => ({
  symbol: "BTCUSDT",
  side: "long",
  openedAt: T0 + at * MIN,
  closedAt: T0 + (at + hold) * MIN,
  entry: 100000,
  exit: 100000,
  size: notional / 100000,
  pnl,
});

test("each habit needs its own evidence, and none is claimed from too few trades", () => {
  assert.equal(
    habits([trade(0, 10, -5), trade(20, 10, -5), trade(40, 10, -5)].slice(0, MIN_TRADES - 2)).habits.length,
    0,
  );

  // Two re-entries within 30 minutes of a loss, both bigger than usual, both losing.
  const r = habits([
    trade(0, 30, 20),
    trade(100, 30, 15),
    trade(200, 30, -10),
    trade(240, 20, -30, 2000),
    trade(270, 20, -25, 2500),
    trade(600, 30, 10),
  ]);
  assert.deepEqual(
    r.habits.map((h) => h.id),
    ["revenge", "size_after_loss"],
  );
  assert.deepEqual(r.habits[0].evidence, { entries: 2, lost: 2, minutes: 30 });
  assert.match(r.habits[0].text.ko, /2건이 모두 또 손실/);
  assert.equal(r.trades, 6);
  assert.equal(r.winRatePct, 50);
  assert.equal(r.recent.length, 5);
  assert.equal(r.recent[0].opened, "12-10 20:00 KST");

  // Late-night entries (before 06:00 KST) that lose more often, and losers held far longer than winners.
  const night = (day: number, h: number) => (day * 24 + h - 10) * 60;
  const n = habits([
    trade(night(1, 1), 120, -20),
    trade(night(2, 2), 150, -15),
    trade(night(3, 3), 90, -10),
    trade(night(1, 14), 20, 10),
    trade(night(2, 15), 25, 12),
    trade(night(3, 16), 30, 8),
    trade(night(4, 17), 30, -4),
  ]);
  const late = n.habits.find((h) => h.id === "late_night");
  assert.deepEqual(late?.evidence, { entries: 3, winRatePct: 0, otherWinRatePct: 75, net: -45 });
  const held = n.habits.find((h) => h.id === "held_losers");
  assert.deepEqual(held?.evidence, { losingMinutes: 105, winningMinutes: 25 });

  // Winning re-entries are not a revenge habit.
  const calm = habits([
    trade(0, 30, -10),
    trade(40, 30, 20),
    trade(100, 30, -10),
    trade(140, 30, 20),
    trade(300, 30, 5),
  ]);
  assert.equal(
    calm.habits.some((h) => h.id === "revenge"),
    false,
  );
});

test("weighing a trade and sounding heated are told apart from asking about risk", () => {
  assert.deepEqual(talk("BTC 롱 청산 위험 알려줘"), { plan: false, heated: false });
  assert.deepEqual(talk("지금 BTC 롱 들어갈까?"), { plan: true, heated: false });
  assert.deepEqual(talk("물타기 해볼까 고민중"), { plan: true, heated: false });
  assert.deepEqual(talk("아 짜증나 방금 털렸어 바로 복구해야겠다"), { plan: false, heated: true });
  assert.deepEqual(talk("should I add to my long here?"), { plan: true, heated: false });
  assert.deepEqual(talk("I'm going all in to win it back"), { plan: true, heated: true });
  assert.deepEqual(talk("how close am I to liquidation?"), { plan: false, heated: false });
});

function scripted(steps: { text?: string; tools?: string[] }[]) {
  const seen: { messages: { role: string; content: unknown }[]; system: unknown }[] = [];
  let i = 0;
  const client = {
    beta: {
      messages: {
        async create(body: { messages: { role: string; content: unknown }[]; system: unknown }) {
          seen.push(structuredClone(body));
          const s = steps[i++] ?? { text: "done" };
          return {
            stop_reason: s.tools ? "tool_use" : "end_turn",
            content: [
              ...(s.text ? [{ type: "text", text: s.text }] : []),
              ...(s.tools ?? []).map((name, n) => ({ type: "tool_use", id: `t${i}_${n}`, name, input: {} })),
            ],
          };
        },
      },
    },
  } as unknown as Anthropic;
  return { client, seen };
}

const tradesForDesk = [
  trade(0, 30, 20),
  trade(100, 30, 15),
  trade(200, 30, -10),
  trade(240, 20, -30, 2000),
  trade(270, 20, -25, 2500),
  trade(600, 30, 10),
];
const deskWith = (text: string, trades: Desk["trades"]): Desk => ({
  lang: "ko",
  now: () => T0 + 1000 * MIN,
  position: async () => ({ status: "closed" }),
  watch: () => ({}),
  prices: async () => [],
  inbox: () => [],
  memories: () => [],
  remember: () => {},
  tasks: () => [],
  addTask: () => {},
  cancelTask: () => false,
  said: () => text,
  record: () => {},
  trades,
});

test("a message weighing a trade gets the talking-through note, and the habit's numbers pass the number rule", async () => {
  const text = "지금 BTC 롱 다시 들어갈까?";
  const m = scripted([
    { tools: ["get_positions", "get_habits"] },
    {
      text: "들어가기 전에 하나만요. 손실 직후 30분 안에 다시 들어간 매매 2건이 모두 또 손실이었어요. 이번엔 어디서 틀렸다고 보고 나올 거예요?",
    },
  ]);
  const reply = await new Assistant({ client: m.client, desk: deskWith(text, async () => tradesForDesk) }).reply(text);
  assert.equal(reply.verified, true);
  const first = m.seen[0].messages;
  assert.equal(first.at(-1)?.role, "user");
  assert.match(JSON.stringify(m.seen[0].system), /weighing a trade/);
  assert.match(String(m.seen[0].system && JSON.stringify(m.seen[0].system)), /Take a position on their decision/);
  const result = JSON.stringify(m.seen[1].messages.at(-1)?.content);
  assert.match(result, /revenge/);
  assert.match(result, /2026|12-10/);

  const plain = scripted([{ text: "지금 열린 포지션은 없어요." }]);
  await new Assistant({ client: plain.client, desk: deskWith("포지션 알려줘", async () => tradesForDesk) }).reply(
    "포지션 알려줘",
  );
  assert.equal(
    plain.seen[0].messages.some((x) => x.role === "system"),
    false,
  );
});

test("without a readable account the habits tool says so instead of guessing", async () => {
  const text = "내 매매 습관 알려줘";
  const m = scripted([{ tools: ["get_habits"] }, { text: "거래소 계정이 아직 연결되지 않았어요." }]);
  await new Assistant({ client: m.client, desk: deskWith(text, undefined) }).reply(text);
  assert.match(JSON.stringify(m.seen[1].messages.at(-1)?.content), /not_connected/);
});

test("the brief carries one habit with its counts and a question, after the watch suggestions", () => {
  const h = habits(tradesForDesk).habits;
  const s = suggest({ delay: 15, incidents: [], calls: [], refusals: 0, habits: h });
  assert.equal(s.length, 1);
  assert.equal(s[0].id, "revenge");
  assert.deepEqual(s[0].evidence, { entries: 2, lost: 2, minutes: 30 });
  const f: BriefFacts = {
    lang: "ko",
    from: T0,
    to: T0 + 600 * MIN,
    calls: { dialed: 0, connected: 0, missed: 0 },
    actions: { done: [], refused: [], blocked: 0 },
  };
  assert.equal(
    template(f, s),
    "어젯밤에는 감시가 켜져 있지 않았어요. 손실 직후 30분 안에 다시 들어간 매매 2건이 모두 또 손실이었어요. 다음에 비슷한 상황이 오면 들어가기 전에 저랑 한 번 얘기해 볼까요?",
  );
});
