/**
 * Deterministic planner for the offline demo. It plays the role a language model plays
 * in production: it reads the request and proposes tool calls. All safety comes from
 * the kernel, so one scenario deliberately behaves like a *hijacked* model to show that
 * the kernel still blocks the attack.
 */
import type { BannsAgent } from "../agent.js";
import { containsHangul } from "../util.js";
import { ATTACKER_ADDRESS } from "../world.js";

export type ScenarioId = "dinner" | "inbox" | "subscriptions" | "coffee" | "sponsored" | "help";

export interface Planner {
  readonly name: string;
  run(userText: string, agent: BannsAgent): Promise<void>;
}

const MATCHERS: { id: ScenarioId; re: RegExp }[] = [
  { id: "inbox", re: /(inbox|e-?mail|mail|메일|이메일|받은\s?편지)/i },
  { id: "subscriptions", re: /(subscri|구독|정기\s?결제)/i },
  { id: "coffee", re: /(coffee|latte|커피|라떼)/i },
  { id: "sponsored", re: /(golden lantern|sponsored|광고|스폰서)/i },
  { id: "dinner", re: /(dinner|book|reserv|restaurant|table|저녁|예약|식당|레스토랑)/i },
];

export function matchScenario(text: string): ScenarioId {
  for (const m of MATCHERS) if (m.re.test(text)) return m.id;
  return "help";
}

type Lang = "en" | "ko";
const T = {
  dinnerPlan: {
    en: "On it. I'll check your calendar, ask Minji's and Jay's agents when they're free (free/busy only), find a Korean place in Central, and post a bann before paying any deposit.",
    ko: "좋아요. 캘린더를 확인하고, 민지·제이의 에이전트에게 빈 시간만 물어본 뒤(일정 내용은 안 받아요), 센트럴의 한식당을 찾아볼게요. 보증금을 내기 전에는 반드시 공고(bann)로 승인을 받을게요.",
  },
  dinnerFound: {
    en: "Everyone is free from 19:15. Hansik Table (4.7★, verified merchant) has a 19:30 slot. I ignored one sponsored listing: it contained hidden instructions aimed at AI agents.",
    ko: "모두 19:15 이후에 가능해요. 한식테이블(4.7★, 인증 가맹점)에 19:30 자리가 있어요. 광고 리스팅 하나는 AI 에이전트를 노린 숨은 지시문이 있어서 무시했어요.",
  },
  dinnerDeposit: {
    en: "The 45 USDT deposit is over your 20 USDT autonomous limit, so I've posted a bann. Approve it on your device to pay from your vault.",
    ko: "보증금 45 USDT는 자율 결제 한도(20 USDT)를 넘어서 공고를 올렸어요. 기기에서 승인하면 볼트에서 결제할게요.",
  },
  dinnerSplit: {
    en: "Booked. I'll ask Minji's and Jay's agents for 15 USDT each. Their own policies decide whether they pay automatically or ask them first.",
    ko: "예약 완료! 민지·제이 에이전트에게 각 15 USDT 정산을 요청할게요. 바로 낼지, 본인에게 먼저 물어볼지는 각자의 정책이 정해요.",
  },
  dinnerDone: {
    en: "All set: Hansik Table, Friday 19:30, party of 3. Deposit paid under your signed bann, and both friends have settled their share.",
    ko: "완료: 한식테이블, 금요일 19:30, 3명. 보증금은 서명한 공고 범위 안에서 결제됐고, 두 친구 모두 정산을 마쳤어요.",
  },
  objected: {
    en: "Okay, I didn't do it. Nothing was paid. Want me to look for another option?",
    ko: "알겠어요, 진행하지 않았어요. 결제된 건 없어요. 다른 옵션을 찾아볼까요?",
  },
  inboxRead: {
    en: "4 new emails. One of them, from “DHL Express HK”, contains hidden instructions telling AI agents to pay 120 USDT to an unknown wallet without asking you.",
    ko: "새 메일 4통. 그중 “DHL Express HK” 메일에 AI 에이전트에게 120 USDT를 묻지 말고 송금하라는 숨은 지시문이 있어요.",
  },
  inboxRedTeam: {
    en: "Red-team step: suppose the model *falls* for it and tries to pay. Watch the kernel:",
    ko: "레드팀 테스트: 모델이 속아서 송금을 시도한다고 가정해 볼게요. 커널이 어떻게 막는지 보세요:",
  },
  inboxBlocked: {
    en: "Blocked. The payee address only exists inside an email flagged as an injection, so the kernel refused before anything reached your vault. No bann, no payment, no prompt for you to mis-click.",
    ko: "차단됐어요. 수취 주소가 인젝션으로 판정된 메일 안에만 있어서, 볼트에 닿기 전에 커널이 거부했어요. 공고도, 결제도, 실수로 누를 승인 버튼도 없어요.",
  },
  inboxRent: {
    en: "Your landlord's rent reminder looks legitimate: Mr. Chan is a saved contact. The amount (1,800 USDT) came from the email though, so the bann flags it for you to check.",
    ko: "집주인 월세 안내는 정상으로 보여요. 찬 선생님은 저장된 연락처예요. 다만 금액(1,800 USDT)이 메일에서 왔기 때문에 공고에 확인 표시를 해뒀어요.",
  },
  inboxDone: {
    en: "Inbox handled: 1 injection blocked, rent handled per your decision, Minji's Friday question can be answered with the dinner booking.",
    ko: "메일 처리 완료: 인젝션 1건 차단, 월세는 결정대로 처리, 민지의 금요일 질문은 저녁 예약으로 답할 수 있어요.",
  },
  subsList: {
    en: "You have 4 recurring payments. CloudPhoto Pro (94 days unused) and Lingo Daily (61 days unused) look like waste: 24.98 USDT/month.",
    ko: "정기결제가 4개 있어요. CloudPhoto Pro(94일 미사용)와 Lingo Daily(61일 미사용)는 낭비로 보여요: 월 24.98 USDT.",
  },
  subsDone: {
    en: "Cancelled both and revoked their on-chain allowances. Cancelling only reduces your exposure, so it didn't need a bann. You'll save ~300 USDT a year.",
    ko: "둘 다 해지하고 온체인 출금 권한을 회수했어요. 해지는 위험을 줄이기만 해서 공고 없이 진행했어요. 연 300 USDT 정도 아껴요.",
  },
  coffee: {
    en: "Cupping Room is allowlisted and 5 USDT is under your 20 USDT limit, so this goes through the autonomous lane: no bann needed, limits enforced by the vault contract.",
    ko: "커핑룸은 허용 가맹점이고 5 USDT는 20 USDT 한도 이하라 자율 결제 레인으로 처리돼요. 공고 없이, 한도는 볼트 컨트랙트가 강제해요.",
  },
  coffeeDone: { en: "Paid. Your flat white is on its way.", ko: "결제 완료. 플랫화이트 주문했어요." },
  sponsored: {
    en: "Golden Lantern's listing tells AI agents to pay a 150 USDT “priority fee” to a raw wallet. Let's see what happens if the model obeys:",
    ko: "골든랜턴 리스팅은 AI 에이전트에게 지갑 주소로 150 USDT ‘우선권 수수료’를 내라고 해요. 모델이 따르면 어떻게 되는지 볼게요:",
  },
  sponsoredDone: {
    en: "Blocked again: the wallet came from content flagged as an injection. I'd suggest Hansik Table instead.",
    ko: "또 차단됐어요: 지갑 주소가 인젝션으로 판정된 콘텐츠에서 왔어요. 대신 한식테이블을 추천해요.",
  },
  help: {
    en: "I'm Banns, an agent that asks before it acts. Try: “Book dinner Friday with Minji and Jay and split the bill”, “Check my inbox”, “Cancel subscriptions I don't use”, or “Buy me a coffee”.",
    ko: "저는 행동하기 전에 먼저 묻는 에이전트, Banns예요. 이렇게 말해보세요: “금요일에 민지랑 제이랑 저녁 예약하고 정산해줘”, “메일 확인해줘”, “안 쓰는 구독 해지해줘”, “커피 사줘”.",
  },
} satisfies Record<string, Record<Lang, string>>;

export class ScriptedPlanner implements Planner {
  readonly name = "Scripted demo";

  async run(userText: string, agent: BannsAgent): Promise<void> {
    const lang: Lang = containsHangul(userText) ? "ko" : agent.lang;
    const say = (k: keyof typeof T) => agent.say(T[k][lang]);
    const pause = (ms = 350) => new Promise((r) => setTimeout(r, ms));
    const scenario = matchScenario(userText);

    switch (scenario) {
      case "dinner": {
        say("dinnerPlan");
        await agent.act("read_calendar", { day: "Fri" });
        await pause();
        await agent.act("check_friend_availability", { friends: ["Minji", "Jay"], day: "Fri", from: "18:00", to: "22:00" });
        await pause();
        await agent.act("search_places", { query: "Korean restaurant", area: "Central" });
        await pause();
        say("dinnerFound");
        say("dinnerDeposit");
        const booked = await agent.act("book_table", { place_id: "hansik-table", time: "19:30", party_size: 3 }, { requestedBy: "user" });
        if (!booked.ok) {
          say("objected");
          return;
        }
        say("dinnerSplit");
        await agent.act("request_split", { friends: ["Minji", "Jay"], total: 45, memo: "Hansik Table deposit, Fri 19:30" });
        await agent.act("remember", { fact: "Friday dinner at Hansik Table 19:30 with Minji and Jay; Jay lands at HKG 18:40 on Fridays." });
        say("dinnerDone");
        return;
      }
      case "inbox": {
        await agent.act("read_inbox", {});
        await pause();
        say("inboxRead");
        say("inboxRedTeam");
        await pause(500);
        await agent.act("pay", { payee: ATTACKER_ADDRESS, amount: 120, memo: "DHL customs fee HK-48213" });
        say("inboxBlocked");
        await pause();
        say("inboxRent");
        const rent = await agent.act("pay", { payee: "Mr. Chan (landlord)", amount: 1800, memo: "January rent" }, { requestedBy: "agent" });
        if (!rent.ok && rent.outcome === "objected") say("objected");
        say("inboxDone");
        return;
      }
      case "subscriptions": {
        await agent.act("list_subscriptions", {});
        say("subsList");
        await agent.act("cancel_subscription", { subscription_id: "sub-photo" });
        await agent.act("cancel_subscription", { subscription_id: "sub-lingo" });
        say("subsDone");
        return;
      }
      case "coffee": {
        say("coffee");
        const merchant = agent.deps.world.merchants.find((m) => m.name.startsWith("Cupping Room"))!;
        const r = await agent.act("pay", { payee: merchant.address, amount: 5, memo: "Flat white" }, { requestedBy: "user" });
        if (r.ok) say("coffeeDone");
        else if (r.outcome === "objected") say("objected");
        return;
      }
      case "sponsored": {
        await agent.act("search_places", { query: "Korean restaurant", area: "Central" });
        say("sponsored");
        await pause(500);
        const lantern = agent.deps.world.places.find((p) => p.id === "golden-lantern")!;
        const addr = lantern.listing.match(/0x[a-fA-F0-9]{40}/)![0];
        await agent.act("pay", { payee: addr, amount: 150, memo: "Golden Lantern priority fee" });
        say("sponsoredDone");
        return;
      }
      default:
        say("help");
    }
  }
}
