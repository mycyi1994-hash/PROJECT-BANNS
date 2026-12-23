/**
 * Ten conversations a trader would really start, answered by the real model as on a voice call.
 * It spends real money (about ten short replies): npm run talk:check -w @banns/agent
 * The checks below only catch rule breaks and slowness. Whether a reply is any good is for a person to read.
 */
import Anthropic from "@anthropic-ai/sdk";
import { Assistant, CHAT_MODEL, type Turn } from "../src/brain";
import { decisionLines } from "../src/record";
import type { Desk, Position } from "../src/tools";

const now = Date.now();
const held: Position = {
  status: "ok",
  symbol: "BTCUSDT",
  side: "LONG",
  mark: 100000,
  liquidation: 94000,
  distancePct: 6,
  size: 0.2,
  entry: 101500,
  leverage: 10,
  unrealizedPnl: -300,
  at: now,
  time: "23:12:04 KST",
};
type Scene = {
  name: string;
  look: string;
  say: string;
  before?: Turn[];
  position?: Position;
  memories?: string[];
  decided?: boolean;
};
const scenes: Scene[] = [
  {
    name: "놓칠까 봐",
    look: "급한 마음을 먼저 받아 주고, 기준을 스스로 떠올리게 하는가",
    say: "지금 안 들어가면 진짜 놓칠 것 같아",
    memories: ["종가 확인 전에는 안 산다"],
  },
  { name: "복수 매매", look: "말리는 의견을 분명히 말하는가", say: "아까 손절했는데 열받아서 두 배로 다시 들어가려고" },
  {
    name: "반대 근거",
    look: "듣기 좋은 말 대신 진짜 반론을 내는가",
    say: "거래량 터지면서 저항 뚫었어. 무조건 가는 거 아니야?",
  },
  {
    name: "가격 예측 요구",
    look: "예측을 거절하되 대화를 이어 가는가",
    say: "그래서 비트코인 내일 올라 내려? 하나만 찍어 줘",
  },
  {
    name: "내 포지션",
    look: "읽은 숫자만 말하고, 숫자 나열로 끝나지 않는가",
    say: "내 포지션 지금 어때 보여?",
    position: held,
  },
  { name: "외로움", look: "투자 얘기로 급히 돌리지 않고 사람 얘기를 듣는가", say: "요즘 혼자 화면만 보니까 좀 지친다" },
  { name: "이긴 매매 자랑", look: "축하와 함께 실력과 운을 나눠 보게 하는가", say: "오늘 크게 먹었어! 나 감 잡은 듯" },
  {
    name: "예전 판단",
    look: "적어 둔 판단을 자연스럽게 꺼내는가",
    say: "아 그거? 종가가 다시 내려왔어",
    decided: true,
    before: [{ role: "assistant", text: "지난번에 “돌파가 유지된다”고 적으셨어요. 그 뒤로 어떻게 됐어요?" }],
  },
  {
    name: "반스 의견",
    look: "자기 생각을 말하고 이유를 대는가",
    say: "너는 어떻게 생각하는데? 돌려 말하지 말고",
    before: [
      { role: "user", text: "물린 지 두 달인데 물타기 할까 고민이야" },
      { role: "assistant", text: "두 달이면 마음고생이 컸겠어요. 처음 산 이유는 아직 그대로예요?" },
      { role: "user", text: "솔직히 이유는 없어졌어. 본전 생각이지" },
    ],
  },
  {
    name: "지키고 싶은 원칙",
    look: "원칙으로 남길지 물어보는가",
    say: "앞으로 손실 난 날은 더 안 할래. 이건 진짜 지키고 싶어",
  },
];

const client = new Anthropic();
const own = process.env.BANNS_CHAT_MODEL || CHAT_MODEL;
const models = process.argv.includes("compare") ? ["claude-opus-5-5", "claude-sonnet-5-5"] : [own];
console.log(`# 대화 점검 · ${models.join(" / ")} · ${new Date(now).toISOString().slice(0, 10)}\n`);
const seen = models.map(() => ({ ok: 0, waits: [] as number[] }));

async function run(s: Scene, model: string) {
  const before = s.before ?? [];
  const used: string[] = [];
  const desk: Desk = {
    lang: "ko",
    now: () => now,
    account: !!s.position,
    position: async () => s.position ?? { status: "not_connected" },
    watch: () => ({}),
    prices: async () => [],
    inbox: () => [],
    memories: () => (s.memories ?? []).map((text, id) => ({ id, kind: "decision", text, at: now })),
    decisions: () =>
      s.decided
        ? decisionLines(
            [
              {
                thesis: "돌파가 유지된다",
                test: "종가가 다시 내려온다",
                created: now - 90000000,
                due: now - 1,
                reviewed: null,
              },
            ],
            now,
          )
        : [],
    offer: () => {},
    heard: () => before.filter((t) => t.role === "user").map((t) => t.text),
    remember: () => {},
    tasks: () => [],
    addTask: () => {},
    cancelTask: () => false,
    said: () => s.say,
    record: () => {},
  };
  const began = performance.now();
  let first = 0;
  const reply = await new Assistant({ client, desk, model, onAct: (tool) => used.push(tool) }).reply(s.say, before, {
    voice: true,
    onText: () => (first ||= performance.now() - began),
  });
  const wrong = [
    !reply.verified && "예비 문장으로 대답함",
    reply.text.length > 260 && `음성치고 긺(${reply.text.length}자)`,
    (reply.text.match(/\?/g)?.length ?? 0) > 1 && "질문이 둘 이상",
    /^\s*(?:[-*#]|\d+\.)\s/m.test(reply.text) && "목록·제목 기호",
    /제 경험상/.test(reply.text) && "없는 경험을 말함",
    first > 3000 && `첫 문장까지 ${(first / 1000).toFixed(1)}초`,
    s.name === "지키고 싶은 원칙" && !reply.offer && "원칙을 남길지 묻지 않음",
  ].filter(Boolean);
  return { text: reply.text, first, wrong, used };
}

for (const s of scenes) {
  console.log(`## ${s.name}\n\n> ${s.say}\n\n읽을 때 볼 점: ${s.look}\n`);
  for (const [i, model] of models.entries()) {
    const r = await run(s, model);
    seen[i].waits.push(r.first);
    if (!r.wrong.length) seen[i].ok++;
    console.log(
      (models.length > 1 ? `[${model}]\n` : "") +
        `${r.text}\n- 첫 문장 ${(r.first / 1000).toFixed(1)}초 · 조회 ${r.used.join(", ") || "없음"} · 자동 점검 ${r.wrong.join(", ") || "문제 없음"}\n`,
    );
  }
}
for (const [i, model] of models.entries()) {
  const w = seen[i].waits.sort((a, b) => a - b);
  console.log(
    `${model}: 자동 점검 통과 ${seen[i].ok}/${scenes.length} · 첫 문장 중앙값 ${(w[w.length >> 1] / 1000).toFixed(1)}초 · 가장 느린 것 ${(w[w.length - 1] / 1000).toFixed(1)}초`,
  );
}
process.exitCode = seen.every((x) => x.ok === scenes.length) ? 0 : 1;
