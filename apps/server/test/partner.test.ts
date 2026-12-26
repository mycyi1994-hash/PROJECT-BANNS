import { tickers } from "../src/chat";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Db, Sealer } from "../src/db";
import { localReply, requestedMarket, generate } from "../src/local";
import { Scheduler } from "../src/scheduler";
import { Registry } from "../src/registry";
import { localVoice } from "../src/speech";

const model = { port: 8080, model: "local" };
const at = Date.UTC(2026, 1, 10, 12, 1);
const hour = 3600000;
const boundary = Math.floor(at/hour) * hour;

test("standalone model has no write access, sees the latest corrections and refuses unsupported prices", async () => {
  let attempts = 0;
  const reply = await localReply("반론은?", [{role:"user",text:"종가 확인 전"}], ["추격하지 않기"], true, model,
    fetch, Date.now, async (_, messages) => {
      attempts++;
      assert.match(messages[0].content, /추격하지 않기/);
      assert.equal(messages[1].content, "종가 확인 전");
      assert.equal(messages[2].content, "반론은?");
      return "BTC 97012 USDT";
    });
  assert.equal(attempts, 2);
  assert.equal(reply.verified, false);
  assert.doesNotMatch(reply.text, /97012/);
  assert.deepEqual(reply.actions, []);
  await assert.rejects(generate({...model,port: 0},[],new AbortController().signal));
});

test("the local model checks current Binance spot data only for an explicit market request", async () => {
  assert.equal(requestedMarket("BTC 선물 거래량"), undefined);
  assert.equal(requestedMarket("비트코인을 놓칠까 봐 걱정돼"), undefined);
  assert.deepEqual(requestedMarket("이더리움 4시간봉 거래량"), {symbol:"ETHUSDT", interval:"4h"});
  const bars = Array.from({length:22}, (_,i) => {
    const time = boundary - (21-i)*hour;
    return [time, "10", "12", "8", "11", i===20?"120":"60", time+hour-1];
  });
  let checks = 0;
  const result = await localReply("BTCUSDT 1h spot candle",[],[],false,model,async url => {
    checks++;
    assert.match(String(url), /^https:\/\/data-api.binance.vision\/api\/v3\/klines\?symbol=BTCUSDT/);
    return Response.json(bars);
  }, () => at, async (_, m) => {
    assert.match(m[0].content, /volumeVs20Average/);
    return "Volume does not establish direction.";
  });
  assert.equal(checks, 1);
  assert.match(result.text, /Binance Spot.*BTCUSDT.*UTC\nClose 11 USDT.*2×/);
  const stale = await localReply("BTC 1h spot candle",[],[],false,model,async () => Response.json(bars),
    () => at + 2*hour, async () => "I would separate the wick from the close.");
  assert.equal(stale.actions[0].state,"unavailable");
  assert.doesNotMatch(stale.text,/Close 11/);
});

test("decisions stay encrypted, editable only by their author, and separate from chat and demo accounts", async t => {
  const db = new Db(":memory:", new Sealer("ab".repeat(32)));
  const registry = new Registry(db,{mode:"demo"});
  t.after(()=>{registry.close(); db.close();});
  const user = (tag:string) => db.watchAccount("bw_"+tag.repeat(64),at,{invite:db.invite(),lang:"ko",tz:"Asia/Seoul"}).user;
  const a=user("1"), b=user("2");
  const scope=db.scope(a.id), other=db.scope(b.id);
  scope.planReflection("거래량이 중요해","마감 위치",at+hour,at);
  scope.clearChat();
  const id = scope.reflections()[0].id;
  assert.equal(other.reflections().length,0);
  assert.equal(other.finishReflection(id,"no",at),false);
  assert.equal(other.deleteReflection(id),false);
  const scheduler = new Scheduler({db,registry,discussionOnly:true});
  await scheduler.brief(a,"morning",at+hour);
  const brief=scope.briefs()[0];
  assert.match(brief.text,/1건/);
  assert.doesNotMatch(brief.text,/청산|포지션|거래량/);
  assert.equal(scope.finishReflection(id,"기각했어",at+hour),true);
  assert.equal(scope.finishReflection(id,"수정",at+hour),false);
  assert.equal(scope.reflections()[0].outcome,"기각했어");
  assert.doesNotMatch(JSON.stringify(db.sql.prepare("SELECT * FROM reflections").all()),/기각|거래량|마감/);
  await scheduler.brief(a,"requested",at+hour+1);
  assert.match(scope.briefs()[0].text,/1건을 복기/);
  assert.equal(scope.deleteReflection(id),true);
  assert.deepEqual(scope.reflections(),[]);
});

test("local speech rejects invalid or oversized input before invoking a worker", async () => {
  const worker = localVoice("/invalid");
  await assert.rejects(worker("listen", Buffer.alloc(10),"ko"),/body/);
  await assert.rejects(worker("listen", Buffer.alloc(960002),"en"),/body/);
  await assert.rejects(worker("listen", Buffer.alloc(9601),"en"),/body/);
  await assert.rejects(worker("speak", Buffer.from("Hello"),"en"),/body/);
});

test("spot tickers reject old, missing, unexpected or non-finite quotes", async () => {
  const good = { symbol:"BTCUSDT", lastPrice:"40", priceChangePercent:"-0.5", closeTime:at };
  const quote = (row: unknown) => tickers(["BTCUSDT"], async () => Response.json([row]), () => at);
  assert.equal((await quote(good))[0].price,40);
  for(const row of [{...good,closeTime: at-120001}, {...good,symbol:"BNBUSDT"}, {...good,lastPrice:"nan"}, null])
    await assert.rejects(quote(row),/prices/);
});

test("local replies retry excessive questions and skip a generic greeting", async () => {
  let calls = 0;
  const answer = await localReply("급해서 판단이 흐려져",[],[],true,model,fetch,Date.now,async (_, messages) => {
    if (!calls++) return "어때요? 왜 그렇죠?";
    assert.match(messages[0].content,/질문도 생략/);
    return "안녕하세요, 가격이 움직였다고 해서 내 기준까지 달라지진 않아요.";
  });
  assert.equal(calls,2);
  assert.ok(answer.verified);
  assert.equal(answer.text, "가격이 움직였다고 해서 내 기준까지 달라지진 않아요.");
});
