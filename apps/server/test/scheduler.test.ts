import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import { create } from "@banns/watch/session";
import { learn, type Incident, type State } from "@banns/watch/engine";
import { suggest, template, writeBrief, type BriefFacts } from "@banns/agent/brief";
import { Db, Sealer, nextKst } from "../src/db";
import { Registry } from "../src/registry";
import type { ClosedTrade } from "@banns/agent/habits";
import { Scheduler, following, incidents, watchedMinutes, type VaultReader } from "../src/scheduler";
import { multi } from "../src/http";

const KEY = "cd".repeat(32);
const db0 = () => new Db(":memory:", new Sealer(KEY));
const addr = (n: number) => ("0x" + String(n).padStart(40, "0")) as `0x${string}`;
// 2026-12-15 07:30 KST
const MORNING = Date.parse("2026-12-14T22:30:00Z");
const H = 3600000;

/** A finished night: armed 23:00–07:00 KST, with the given alerts. */
function night(alerts: Partial<Incident>[], end = MORNING - 30 * 60000): State {
  const s = create("live", end - 8 * H, "ko").state;
  s.rule = { ...s.rule, threshold: 3, delay: 15 };
  s.logs = [
    { seq: 2, at: end, kind: "expired" },
    { seq: 1, at: end - 8 * H, kind: "armed" },
  ];
  s.records = alerts.map((a, i) => ({
    id: i + 1,
    rule: s.rule,
    revision: 1,
    trigger: { side: "LONG", mark: 100000, liq: 97500, at: a.began! },
    began: a.began!,
    ...a,
  })) as Incident[];
  return s;
}
/** A registry stand-in that serves one recorded watch and counts pushes. */
function fakeRegistry(state: State, lows: { pct: number; at: number }[] = [], trades?: ClosedTrade[]) {
  const told: string[] = [];
  const service = {
    record: { state, lows, push: true },
    tell: (k: string) => told.push(k),
    ...(trades && { trades: async () => trades }),
  };
  return { registry: { get: () => service } as unknown as Registry, told };
}

test("the watch log gives watched minutes, and records give the night's alerts", () => {
  const s = night([
    { began: MORNING - 3 * H, recovered: MORNING - 3 * H + 12000 },
    { began: MORNING - 2 * H, urgent: MORNING - 2 * H + 5000, called: MORNING - 2 * H + 20000, delivery: "ended" },
  ]);
  assert.equal(watchedMinutes(s, MORNING - 24 * H, MORNING), 480);
  assert.equal(watchedMinutes(s, MORNING - 4 * H, MORNING), 210, "clipped to the window");
  const r = incidents(s, MORNING - 24 * H, MORNING);
  assert.deepEqual(
    r.map((x) => [Math.round(x.triggerPct * 100) / 100, x.urgent, x.called, x.recoveredAfter]),
    [
      [2.5, false, false, 12],
      [2.5, true, true, undefined],
    ],
  );
});

test("suggestions come from fixed rules with their evidence, and urgent alerts are never counted for waiting", () => {
  const quick = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      began: i,
      triggerPct: 2.5,
      urgent: false,
      called: false,
      acknowledged: false,
      recoveredAfter: 10,
    }));
  const slow = { began: 9, triggerPct: 2.5, urgent: false, called: true, acknowledged: true, recoveredAfter: 300 };
  const urgent = { began: 10, triggerPct: 0.8, urgent: true, called: true, acknowledged: true };
  // The brief takes the watch screen's own rule: it suggests waiting only when that rule does.
  const base = { delay: 15 as const, incidents: [...quick(5), slow, slow, urgent, urgent], calls: [], refusals: 0 };
  assert.equal(suggest(base).length, 0, "short alerts alone are not enough: the owner has not rated them");
  const s = suggest({ ...base, wait: { compared: 4, avoided: 3, suggest: true } });
  assert.equal(s[0].id, "wait_longer");
  assert.deepEqual(s[0].evidence, { rated: 4, avoidable: 3 });
  assert.deepEqual(s[0].change, { delay: 30 });
  assert.match(s[0].text.ko, /'괜한 전화였다'고 표시하신 전화 4통 중 3통은 30초 안에/);
  assert.match(s[0].text.ko, /아주 가까울 때는 지금처럼 바로 전화/);
  assert.equal(suggest({ ...base, wait: { compared: 4, avoided: 3, suggest: false } }).length, 0);
  assert.equal(suggest({ ...base, delay: 30, wait: { compared: 4, avoided: 3, suggest: true } }).length, 0);
  // Missed calls and stopped money actions each have their own rule.
  const other = suggest({
    delay: 15,
    incidents: [],
    calls: [
      { dialed: 1, connected: false },
      { dialed: 2, connected: false },
      { dialed: 3, connected: true },
    ],
    refusals: 3,
  });
  assert.deepEqual(
    other.map((x) => [x.id, x.evidence]),
    [
      ["missed_calls", { calls: 3, missed: 2 }],
      ["refused_attempts", { refused: 3 }],
    ],
  );
});

const facts: BriefFacts = {
  lang: "ko",
  from: MORNING - 24 * H,
  to: MORNING,
  watch: {
    active: false,
    threshold: 3,
    delay: 15,
    watchedMinutes: 480,
    closestPct: 2.4137,
    closestAt: MORNING - 3 * H,
    incidents: [
      {
        began: MORNING - 3 * H,
        triggerPct: 2.5,
        urgent: false,
        called: false,
        acknowledged: false,
        recoveredAfter: 12,
      },
    ],
  },
  calls: { dialed: 0, connected: 0, missed: 0 },
  vault: { status: "ok", balance: "120.5", spentToday: "0", dailyLimit: "60", paused: false, waiting: [], applied: [] },
  actions: { done: [], refused: [{ tool: "transfer_to_own", reason: "PayeeNotAllowed" }], blocked: 2 },
};

test("the template brief states only the night's facts", () => {
  const text = template(facts, []);
  assert.equal(
    text,
    "어젯밤 8시간 감시했어요. 가장 가까웠던 때는 04:30, 청산가까지 2.41% 남았을 때예요. 기준 안으로 1번 들어왔고, 기준 밖으로 다시 멀어졌어요. 금고에서 실행된 일 0건, 규칙에 막힌 요청 3건이에요. 금고 잔고는 120.5 USDT예요.",
  );
  const idle = template(
    { ...facts, watch: undefined, vault: undefined, actions: { done: [], refused: [], blocked: 0 } },
    [],
  );
  assert.equal(idle, "오늘 마음이 가는 자리가 있어요? 뭐가 보이면 생각을 바꿀지부터 같이 정해 봐요.");
  const mine = template(
    {
      ...facts,
      watch: undefined,
      vault: undefined,
      actions: { done: [], refused: [], blocked: 0 },
      due: [{ thesis: "돌파가 유지된다", test: "종가가 내려온다" }],
      market: [
        { symbol: "BTC", price: 97420.4, changePct: -1.24, day: { range: "inside", volumeVs20Average: 0.8 } },
        { symbol: "ETH", price: 3300, changePct: 2 },
      ],
    },
    [],
  );
  assert.equal(
    mine,
    '다시 보기로 한 판단이 있어요. "돌파가 유지된다" 그 뒤로 어떻게 됐어요? 비트코인은 하루 동안 1.2% 내려 97,420달러예요. 어제 일봉은 그 전 20일 범위 안에서 마감했어요.',
  );
});

test("Claude writes the brief only if every number is in the facts; otherwise the template is sent", async () => {
  const reply = (text: string) => {
    const seen: any[] = [];
    const client = {
      beta: {
        messages: {
          create: async (req: any) => {
            seen.push(req);
            return { stop_reason: "end_turn", content: [{ type: "text", text }] };
          },
        },
      },
    };
    return { client: client as any, seen };
  };
  const good = reply("밤새 기준 안으로 한 번 들어왔다가 12초 만에 풀렸어요. 가장 가까웠던 건 04:30, 2.41%였어요.");
  const ok = await writeBrief(facts, [], good.client);
  assert.equal(ok.by, "claude");
  assert.equal(good.seen[0].model, "claude-opus-5-5");
  assert.equal(good.seen[0].fallbacks, "default");
  assert.match(good.seen[0].messages[0].content, /"time":"04:30"/, "times are given already written");
  const made = reply("밤새 손실은 37 USDT였어요.");
  const no = await writeBrief(facts, [], made.client);
  assert.equal(no.by, "template", "a number the model made up sends the template instead");
  assert.equal(no.text, template(facts, []));
  const down = {
    beta: {
      messages: {
        create: async () => {
          throw Error("overloaded");
        },
      },
    },
  };
  assert.equal((await writeBrief(facts, [], down as any)).by, "template");
  assert.equal((await writeBrief(facts, [])).by, "template", "no API key: template");
});

test("a daily brief is stored with its suggestion, pushed, and moved to the same time tomorrow", async () => {
  const db = db0();
  const u = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul", MORNING - 10 * H).user;
  // Calls the owner rated: three cleared by themselves within 30 seconds and were rated noise.
  const recent = (h: number, cleared: number, rating: "noise" | "useful" = "noise") => ({
    began: MORNING - h * H,
    called: MORNING - h * H + 15000,
    verified: MORNING - h * H + 18000,
    recovered: MORNING - h * H + cleared * 1000,
    rating,
  });
  const state = night([recent(30, 22), recent(28, 25), recent(5, 28), recent(4, 300, "useful")]);
  const { registry, told } = fakeRegistry(state, [
    { pct: 2.6, at: MORNING - 5 * H },
    { pct: 2.4137, at: MORNING - 3 * H },
  ]);
  let now = MORNING + 60000;
  const scheduler = new Scheduler({ db, registry, now: () => now });
  const task = db.scope(u.id).tasks()[0];
  assert.equal(task.kind, "morning_brief", "every user starts with a 07:30 brief");
  assert.equal(Number(task.next_at), MORNING);
  assert.equal(await scheduler.tick(), 1);
  const [brief] = db.scope(u.id).briefs();
  assert.equal(brief.kind, "morning");
  assert.equal(brief.by, "template");
  assert.match(brief.text, /가장 가까웠던 때는 04:30, 청산가까지 2\.41%/);
  // The same rule as the watch screen: three of four rated calls cleared within 30 seconds as noise.
  assert.equal(learn(state).suggest, true);
  assert.equal(brief.suggestions![0].id, "wait_longer");
  assert.match(brief.text, /'괜한 전화였다'고 표시하신 전화 4통 중 3통은 30초 안에 저절로 기준 밖으로 나갔어요/);
  assert.deepEqual(told, ["brief"]);
  const after = db.scope(u.id).tasks()[0];
  assert.equal(after.status, "scheduled");
  assert.equal(Number(after.next_at), MORNING + 86400000);
  assert.equal(after.last_result, "brief " + brief.id);
  assert.equal(await scheduler.tick(), 0, "nothing runs twice");
  // The server was down for the whole morning: that day's brief is skipped, not sent at noon.
  now = MORNING + 86400000 + 3 * H;
  await scheduler.tick();
  assert.equal(db.scope(u.id).briefs().length, 1);
  assert.equal(db.scope(u.id).tasks()[0].last_result, "skipped");
  assert.equal(Number(db.scope(u.id).tasks()[0].next_at), MORNING + 2 * 86400000);
  // The next morning: the 30-second suggestion was said yesterday, so not again this week.
  const second = await scheduler.brief(db.user(u.id)!, "morning", MORNING + 2 * 86400000);
  assert.ok(
    !db
      .scope(u.id)
      .briefs()
      .find((b) => b.id === second)!
      .suggestions!.some((x) => x.id === "wait_longer"),
  );
  db.close();
});

test("a brief asked for before dawn does not shorten the morning brief's night", async () => {
  const db = db0();
  const u = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul", MORNING - 10 * H).user;
  const scope = db.scope(u.id);
  scope.remember("decision", "93000 깨지면 정리", "user", MORNING - 5 * H);
  const { registry } = fakeRegistry(night([]), []);
  const scheduler = new Scheduler({ db, registry, now: () => MORNING });
  await scheduler.brief(db.user(u.id)!, "requested", MORNING - 90 * 60000);
  const id = await scheduler.brief(db.user(u.id)!, "morning", MORNING);
  const morning = scope.briefs().find((b) => b.id === id)!;
  // The plan from 02:30 is still in the 07:30 brief, though a brief was asked for at 06:00.
  assert.match(JSON.stringify(morning.facts), /93000 깨지면 정리/);
  db.close();
});

test("asking in chat for a new brief time replaces the old one; a night watch starts now and needs one armed night first", async (t) => {
  const db = db0();
  let now = MORNING - 10 * H; // 21:30 KST
  const registry = new Registry(db, { mode: "demo", now: () => now });
  t.after(() => {
    registry.close();
    db.close();
  });
  const u = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul", now).user;
  const scope = db.scope(u.id);
  scope.replaceDaily("morning_brief", { at: "08:00" }, nextKst(now, "08:00"));
  assert.deepEqual(
    scope.tasks().map((x) => [x.kind, x.status]),
    [
      ["morning_brief", "canceled"],
      ["morning_brief", "scheduled"],
    ],
  );
  const scheduler = new Scheduler({ db, registry, now: () => now });
  scope.addTask("night_watch", { end: "07:00", threshold: 2 }, now);
  await scheduler.tick();
  let w = scope.tasks().find((x) => x.kind === "night_watch")!;
  assert.equal(w.status, "failed");
  assert.equal(w.last_result, "failed: first", "the first night is armed in the app, where calls are agreed to");
  assert.equal(registry.get(u.id)!.view.state.active, false);
  // After one night armed in the app, chat can start the next ones with the same settings.
  const watch = registry.get(u.id)!;
  watch.command({
    type: "arm",
    threshold: 3,
    end: "07:00",
    delay: 30,
    consent: true,
    backup: true,
    lang: "ko",
    arm: "dialog",
  });
  watch.command({ type: "stop" });
  scope.addTask("night_watch", { end: "06:30", threshold: 2 }, now);
  await scheduler.tick();
  w = scope.tasks().filter((x) => x.kind === "night_watch")[1];
  assert.equal(w.status, "done");
  assert.equal(w.last_result, "armed");
  const s = registry.get(u.id)!.view.state;
  assert.equal(s.active, true);
  assert.deepEqual([s.rule.threshold, s.rule.delay, s.rule.arm], [2, 30, "dialog"]);
  assert.equal(new Date(s.rule.until + 9 * H).toISOString().slice(11, 16), "06:30");
});

test("an owner-signed change is applied once its wait is over, and the brief says so", async () => {
  const db = db0();
  let now = MORNING - 10 * H;
  const u = db.join(db.invite(), addr(1), addr(11), "en", "Asia/Seoul", now).user;
  const ready = now + 2 * H;
  let pending = ready;
  const applied: string[] = [];
  const vault: VaultReader = {
    queued: async () => ({ rules: pending, policy: 0, now }),
    apply: async (which) => {
      applied.push(which);
      pending = 0;
      return { status: "done", hash: "0xabc" };
    },
    state: async () => ({
      vault: addr(11),
      token: addr(5),
      balance: "100",
      perTxLimit: "20",
      dailyLimit: "60",
      spentToday: "0",
      paused: false,
    }),
  } as VaultReader;
  const { registry } = fakeRegistry(night([]));
  const scheduler = new Scheduler({ db, registry, vault: () => vault, now: () => now });
  await scheduler.tick();
  const queued = db
    .scope(u.id)
    .tasks()
    .find((x) => x.kind === "apply_queued")!;
  assert.equal(Number(queued.next_at), ready, "scheduled for when the wait ends");
  assert.deepEqual(applied, []);
  now = ready + 1000;
  await scheduler.tick();
  assert.deepEqual(applied, ["rules"]);
  assert.deepEqual(
    db
      .scope(u.id)
      .actions()
      .map((a) => [a.tool, a.verdict, a.tx]),
    [["apply_queued", "executed", "0xabc"]],
  );
  // Swept again later: nothing queued any more, nothing scheduled.
  now += 31 * 60000;
  await scheduler.tick();
  assert.equal(
    db
      .scope(u.id)
      .tasks()
      .filter((x) => x.kind === "apply_queued").length,
    1,
  );
  now = MORNING + 1000;
  await scheduler.tick();
  assert.match(db.scope(u.id).briefs()[0].text, /The looser rules you signed finished waiting and now apply\./);
  db.close();
});

test("the app reads its briefs, marks one opened once, and can ask for a few on demand", async (t) => {
  const db = db0();
  const now = MORNING + 1000;
  const registry = new Registry(db, { mode: "demo", now: () => now });
  const scheduler = new Scheduler({ db, registry, now: () => now });
  const server = multi(
    { db, registry, scheduler, vaultOwner: async () => addr(1), now: () => now },
    "/unused",
    "http://localhost:80",
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    registry.close();
    db.close();
  });
  const a = server.address();
  assert(a && typeof a !== "string");
  const { token } = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul", now);
  const other = db.join(db.invite(), addr(2), addr(12), "ko", "Asia/Seoul", now);
  const call = (method: string, path: string, body?: unknown, who = token) =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const req = request(
        "http://127.0.0.1:" + a.port + path,
        {
          method,
          headers: {
            host: "localhost",
            authorization: "Bearer " + who,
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
  const first = await call("POST", "/api/brief/now", {});
  assert.equal(first.status, 200);
  const list = await call("GET", "/api/brief");
  assert.equal(list.json.briefs.length, 1);
  assert.doesNotMatch(list.json.briefs[0].text, /감시|연결/, "what is switched off is not news");
  assert.match(list.json.briefs[0].text, /\?/);
  assert.equal(list.json.briefs[0].facts, undefined, "the app gets the text, not the raw facts");
  assert.deepEqual(
    list.json.tasks.map((x: any) => x.kind),
    ["morning_brief"],
  );
  assert.equal((await call("POST", "/api/brief/open", { id: first.json.id })).json.opened, true);
  assert.equal(
    (await call("POST", "/api/brief/open", { id: first.json.id })).json.opened,
    false,
    "opened is kept once",
  );
  assert.equal(
    (await call("POST", "/api/brief/open", { id: first.json.id }, other.token)).json.opened,
    false,
    "not another user's",
  );
  assert.equal((await call("GET", "/api/brief", undefined, other.token)).json.briefs.length, 0);
  await call("POST", "/api/brief/now", {});
  await call("POST", "/api/brief/now", {});
  assert.equal((await call("POST", "/api/brief/now", {})).status, 429, "three a day on demand");
});

test("following keeps the time of day", () => {
  assert.equal(following(MORNING, MORNING + 1), MORNING + 86400000);
  assert.equal(following(MORNING, MORNING + 3 * 86400000), MORNING + 4 * 86400000);
});

test("a trading habit from the account's fills reaches the brief once a week, not every morning", async () => {
  const db = db0();
  const u = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul", MORNING - 10 * H).user;
  const M = 60000;
  const t = (at: number, hold: number, pnl: number, notional = 1000): ClosedTrade => ({
    symbol: "BTCUSDT",
    side: "long",
    openedAt: MORNING - 3 * 24 * H + at * M,
    closedAt: MORNING - 3 * 24 * H + (at + hold) * M,
    entry: 100000,
    exit: 100000,
    size: notional / 100000,
    pnl,
  });
  const trades = [
    t(0, 30, 20),
    t(100, 30, 15),
    t(200, 30, -10),
    t(240, 20, -30, 2000),
    t(270, 20, -25, 2500),
    t(600, 30, 10),
  ];
  const { registry } = fakeRegistry(night([]), [], trades);
  let now = MORNING + 60000;
  const scheduler = new Scheduler({ db, registry, now: () => now });
  await scheduler.tick();
  const [first] = db.scope(u.id).briefs();
  assert.deepEqual(
    first.suggestions!.map((x) => x.id),
    ["revenge"],
  );
  assert.match(first.text, /손실 직후 30분 안에 다시 들어간 매매 2건이 모두 또 손실이었어요/);
  assert.match(first.text, /들어가기 전에 저랑 한 번 얘기해 볼까요\?/);
  // The next morning the same habit is not repeated; the one not told yet comes instead.
  now += 24 * H;
  await scheduler.tick();
  const [second] = db.scope(u.id).briefs();
  assert.deepEqual(
    second.suggestions!.map((x) => x.id),
    ["size_after_loss"],
  );
  db.close();
});

test("the morning brief quotes the plan the user kept and asks how it went once a trade closed", async () => {
  const db = new Db(":memory:", new Sealer(KEY));
  const u = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul", MORNING - 10 * H).user;
  db.scope(u.id).remember("decision", "93000 깨지면 바로 정리", "user", MORNING - 8 * H);
  db.scope(u.id).remember("preference", "레버리지 5배까지만", "user", MORNING - 8 * H);
  const closed: ClosedTrade = {
    symbol: "BTCUSDT",
    side: "long",
    openedAt: MORNING - 6 * H,
    closedAt: MORNING - 5 * H,
    entry: 94000,
    exit: 93000,
    size: 0.01,
    pnl: -10.4,
  };
  const { registry } = fakeRegistry(night([]), [], [closed]);
  const scheduler = new Scheduler({ db, registry, now: () => MORNING + 60000 });
  await scheduler.tick();
  const [b] = db.scope(u.id).briefs();
  assert.match(b.text, /어제 이후 정리된 매매는 1건, 손익 합계 -10.4 USDT예요/);
  assert.match(b.text, /남겨 두신 계획은 "93000 깨지면 바로 정리"였어요. 그 계획대로 됐는지 한 줄로 남겨 볼래요\?/);
  assert.doesNotMatch(b.text, /레버리지 5배/, "only decisions are followed up");
  db.close();
});

test("daily tasks follow the user's own time zone, across daylight-saving changes", () => {
  const db = new Db(":memory:", new Sealer(KEY));
  const at = Date.parse("2027-03-13T12:00:00Z"); // 07:00 in New York, the day before clocks go forward
  const u = db.join(db.invite(), addr(1), addr(11), "en", "America/New_York", at).user;
  const brief = db.scope(u.id).tasks()[0];
  assert.equal(new Date(Number(brief.next_at)).toISOString(), "2027-03-13T12:30:00.000Z", "07:30 EST");
  const due = Number(brief.next_at);
  assert.equal(
    new Date(following(due, due + 1000, "07:30", u.tz)).toISOString(),
    "2027-03-14T11:30:00.000Z",
    "07:30 EDT",
  );
  assert.equal(following(due, due + 1000), due + 86400000, "without the local time it keeps the old offset");
  const k = db.join(db.invite(), addr(2), addr(12), "ko", "Asia/Seoul", at).user;
  assert.equal(Number(db.scope(k.id).tasks()[0].next_at), nextKst(at, "07:30"));
  db.close();
});
