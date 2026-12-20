/* ------------------------------------------------------------------ *
 * The demo brain: answers from local mock state when the app is not   *
 * signed in to an assistant server. Nothing here runs on a server     *
 * session; the real assistant lives in packages/agent.                *
 * ------------------------------------------------------------------ */
import { getLang, mmss, num, t, tx, usd, type Text } from "./i18n";
import { contacts, liqDistance, liqPrice, pnl, short, type Approval, type Blocked, type CalendarItem, type Card, type Effect, type Rule, type TokenId } from "./model";
import { findTerm, type Term } from "./glossary";
import { cooldownLeft, type Store } from "./store";
import { habits, type HabitReport } from "@banns/agent/habits";
import { talk } from "@banns/agent/talk";
import { getTrades, tradePnl } from "./journal";
import type { AskContext, Reply } from "./api";

/** The same fixed habit rules the server runs on exchange fills, here over the sample journal. */
export function journalHabits(): HabitReport {
  return habits(
    getTrades().map((x) => ({
      symbol: x.symbol,
      side: x.side,
      openedAt: x.openedAt,
      closedAt: x.closedAt,
      entry: x.entry,
      exit: x.exit,
      size: x.size,
      pnl: tradePnl(x),
    })),
  );
}

/* ------------------------------ rules ------------------------------ */

export type RuleDraft = Extract<Effect, { kind: "rule" }>["rule"];

const firstNumber = (s: string) => {
  // Addresses contain digits ("0x52a1…") that must not be read as an amount.
  const m = s.replace(/0x[0-9a-f…]+/gi, " ").replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? +m[0] : null;
};

/** Every number in a sentence, in order, with addresses ignored. */
const allNumbers = (s: string) => (s.replace(/0x[0-9a-f…]+/gi, " ").replace(/,/g, "").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

/** Turn a sentence into a rule the vault can hold. Returns null when it is not a rule. */
export function parseRule(text: string): RuleDraft | null {
  const q = text.toLowerCase();
  const n = firstNumber(q);
  if (/하루.*손실|일일.*손실|손실.*(한도|까지)|daily loss|lose more than|loss limit|in a day/.test(q)) {
    const v = n ?? 100;
    return {
      kind: "loss-limit",
      title: [`하루 손실 ${num(v)} USDC에서 멈춤`, `Stop after losing ${num(v)} USDC in a day`],
      value: v,
    };
  }
  if (/(손실|손절|잃).*(분|시간|막|멈|금지|쉬)|복수|cool\s?down|after (a |any |my )?(los|stop)/.test(q)) {
    const mins = n && /시간|hour/.test(q) ? n * 60 : n;
    const m = mins && mins <= 240 ? mins : 30;
    return {
      kind: "cooldown",
      title: [`손실 후 ${m}분 주문 금지`, `No new orders for ${m} min after a loss`],
      value: m,
    };
  }
  if (/새벽|밤\s?\d|심야|자정|late|night|midnight|after \d+\s?(am|pm)/.test(q)) {
    const h = n !== null && n <= 6 ? n : 1;
    return {
      kind: "night",
      title: [`새벽 ${h}시~7시 주문 금지`, `No orders from ${h} to 7 AM`],
      value: h,
    };
  }
  if (/레버리지|배\s?(이상|넘|초과|까지|이하)|leverage|\dx\b/.test(q)) {
    const x = n && n <= 125 ? n : 5;
    return {
      kind: "leverage",
      title: [`레버리지 최대 ${x}배`, `Leverage capped at ${x}×`],
      value: x,
    };
  }
  if (/한도|limit/.test(q) && n) {
    return {
      kind: "daily-limit",
      title: ["하루 한도", "Daily limit"],
      value: n,
    };
  }
  if (/에서만|허용|only on|allow ?list|whitelist/.test(q)) {
    return {
      kind: "allowlist",
      title: ["PancakeSwap에서만 스왑", "Swap only on PancakeSwap"],
    };
  }
  return null;
}

export const ruleTemplates = (): { label: string; prompt: string }[] => [
  { label: t("손실 뒤 30분 멈춤", "Pause after a loss"), prompt: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss") },
  { label: t("새벽 주문 막기", "No late-night orders"), prompt: t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM") },
  { label: t("레버리지 5배까지", "Leverage up to 5x"), prompt: t("레버리지는 5배까지만", "Cap leverage at 5x") },
  { label: t("하루 손실 100 USDC", "Daily loss 100 USDC"), prompt: t("하루 손실 100 USDC 넘으면 멈춰줘", "Stop me after losing 100 USDC in a day") },
];

function ruleApproval(draft: RuleDraft, s?: Store): Approval {
  if (draft.kind === "daily-limit" && draft.value && s) {
    const raise = draft.value > s.vault.dailyLimit;
    return {
      title: ["하루 한도 변경 서명", "Sign a daily limit change"],
      rows: [
        [["지금 한도", "Current limit"], `${num(s.vault.dailyLimit)} USDC`],
        [["바꿀 한도", "New limit"], `${num(draft.value)} USDC`],
        [["적용 시점", "Takes effect"], raise ? ["24시간 뒤", "In 24 hours"] : ["서명 즉시", "As soon as you sign"]],
        [["저장 위치", "Stored in"], ["BNB Chain 금고", "Vault on BNB Chain"]],
      ],
      status: "pending",
      done: raise ? ["24시간 뒤 적용돼요", "Applies in 24 hours"] : [`하루 한도 ${num(draft.value)} USDC`, `Daily limit ${num(draft.value)} USDC`],
      cta: ["길게 눌러 서명", "Hold to sign"],
      effect: { kind: "rule", rule: draft },
    };
  }
  return {
    title: ["규칙 서명 요청", "Sign a rule"],
    rows: [
      [["규칙", "Rule"], draft.title],
      [["적용 범위", "Applies to"], ["현물 · 선물 · 스왑", "Spot · futures · swaps"]],
      [["해제", "Removal"], ["24시간 뒤", "After 24 hours"]],
      [["저장 위치", "Stored in"], ["BNB Chain 금고", "Vault on BNB Chain"]],
    ],
    status: "pending",
    done: ["규칙을 걸었어요", "Rule set"],
    cta: ["길게 눌러 서명", "Hold to sign"],
    effect: { kind: "rule", rule: draft },
  };
}

/* --------------------------- order checks --------------------------- */

const paused = (): Blocked => ({
  title: ["금고 정지됨", "Vault frozen"],
  rule: ["긴급 정지", "Emergency freeze"],
  rows: [[["상태", "State"], ["모든 송금·주문 멈춤", "All transfers and orders stopped"]]],
  code: "Paused",
});

/**
 * Would the vault let this through right now? The daily limit only counts money
 * that leaves your accounts (`outgoing`); swaps and margin stay inside them.
 */
function checkOrder(s: Store, o: { usd: number; leverage?: number; what: Text; outgoing?: boolean }): Blocked | null {
  if (s.vault.paused) return paused();
  const left = cooldownLeft(s);
  if (left > 0) {
    return {
      title: ["주문 차단", "Order refused"],
      rule: s.hasRule("cooldown")?.title ?? ["손실 후 주문 금지", "No orders after a loss"],
      rows: [
        [["요청", "Request"], o.what],
        [["남은 시간", "Time left"], mmss(left)],
      ],
      code: "CooldownActive",
      until: s.vault.cooldownUntil,
    };
  }
  const lev = s.hasRule("leverage");
  if (lev && o.leverage && lev.value && o.leverage > lev.value) {
    return {
      title: ["주문 차단", "Order refused"],
      rule: lev.title,
      rows: [
        [["요청", "Request"], o.what],
        [["요청한 레버리지", "Requested leverage"], `${o.leverage}×`],
        [["허용", "Allowed"], `${lev.value}×`],
      ],
      code: "OverLeverage",
    };
  }
  const night = s.hasRule("night");
  const hour = new Date(s.now).getHours();
  if (night && night.value !== undefined && hour >= night.value && hour < 7) {
    return {
      title: ["주문 차단", "Order refused"],
      rule: night.title,
      rows: [[["요청", "Request"], o.what]],
      code: "QuietHours",
    };
  }
  if (o.outgoing && o.usd > s.remaining) {
    return {
      title: ["차단", "Refused"],
      rule: ["하루 한도", "Daily limit"],
      rows: [
        [["요청", "Request"], o.what],
        [["오늘 보낸 금액", "Sent today"], `${num(s.vault.usedToday)} / ${num(s.vault.dailyLimit)} USDC`],
        [["남은 한도", "Left today"], `${num(s.remaining)} USDC`],
      ],
      code: "OverDailyLimit",
    };
  }
  return null;
}

const vaultChecks = (s: Store, usdValue: number, outgoing = false): Text[] => [
  !outgoing
    ? ["내 계정 안에서 이동", "Stays inside your accounts"]
    : [`하루 한도 안 (${num(s.vault.usedToday + Math.round(usdValue))} / ${num(s.vault.dailyLimit)} USDC)`, `Inside daily limit (${num(s.vault.usedToday + Math.round(usdValue))} / ${num(s.vault.dailyLimit)} USDC)`],
  ["규칙 통과", "Passes your rules"],
];

/* ---------------------------- the brain ---------------------------- */

const TOKEN_WORDS: [RegExp, TokenId][] = [
  [/btc|비트|bitcoin/, "BTC"],
  [/\beth\b|ethereum|ether\b|이더/, "ETH"],
  [/bnb|비앤비|바이낸스코인/, "BNB"],
  [/\bsol\b|솔라나|solana/, "SOL"],
  [/usdt|테더|tether/, "USDT"],
  [/usdc/, "USDC"],
];
const findTokens = (q: string) => {
  const hits: { token: TokenId; at: number }[] = [];
  for (const [re, token] of TOKEN_WORDS) {
    const m = q.match(re);
    if (m && m.index !== undefined) hits.push({ token, at: m.index });
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.token);
};

const calendar = (): CalendarItem[] => [
  { time: "22:30", title: ["미국 소비자물가지수 (CPI)", "US consumer prices (CPI)"], level: 3 },
  { time: "22:30", title: ["미국 신규 실업수당 청구", "US jobless claims"], level: 2 },
  { time: "03:00", title: ["미국 30년물 국채 입찰", "US 30-year bond auction"], level: 1 },
];

/** A talk-through in progress: which of the three questions waits, and the user's answers in their words. */
type ChatTalk = { step: number; said: (string | undefined)[]; reminded?: number; advanced?: boolean };
let talkState: ChatTalk | undefined;
const TALK_QS = () => [
  t("왜 꼭 지금이어야 해요? 한 문장이면 돼요.", "Why now? One sentence is enough."),
  t("어디까지 가면 틀렸다고 보고 나올 거예요? 가격이나 %로요.", "Where would you admit you're wrong and get out? A price or a percent."),
  t("마지막으로, 이번에 잃어도 괜찮은 금액은 얼마예요?", "Last one: how much are you ready to lose on it?"),
];
/**
 * Which question an answer fills, whatever was asked: people answer out of order ("85000 깨지면" to "why now").
 * 0 why, 1 where it is wrong, 2 what it may cost; undefined when the words do not say.
 */
const slotOf = (x: string): number | undefined => {
  const v = x.trim().toLowerCase();
  if (/잃|손실|날려|날릴|lose|loss/.test(v) || /\d\s*(달러|불|usd|usdt|만원|원)|\$\s*\d/.test(v)) return 2;
  if (/깨지|깨면|손절|아래|밑|이탈|무너|stop|below|under|break/.test(v) || /\d\s*%/.test(v) || (/^\d[\d,.]*$/.test(v) && +v.replace(/,/g, "") >= 1000)) return 1;
  return undefined;
};
const quote = (x: string) => {
  const v = x.replace(/\s+/g, " ").trim();
  return v.length > 40 ? v.slice(0, 40) + "…" : v;
};

/** Every reply; a question asked mid talk-through gets its answer, then the waiting question once. */
export function localBrain(input: string, ctx: AskContext): Reply {
  const before = talkState;
  if (before) before.advanced = false;
  const reply = brain(input, ctx);
  const now = talkState;
  if (!now || now !== before || now.advanced || now.reminded === now.step) return reply;
  now.reminded = now.step;
  const note = t("아까 질문으로 돌아가면, ", "Back to my question: ") + TALK_QS()[now.step];
  const at = reply.text.indexOf("\n\n->");
  return { ...reply, text: at < 0 ? reply.text + "\n\n" + note : reply.text.slice(0, at) + "\n\n" + note + reply.text.slice(at) };
}

function brain(input: string, { store: s, expert, name }: AskContext): Reply {
  const raw = input.toLowerCase();
  const q = raw.replace(/\s/g, "");
  const mode = expert ? "expert" : "fast";
  const seconds = +(expert ? 9 + Math.random() * 7 : 1.2 + Math.random() * 2).toFixed(1);
  const out = (text: string, cards?: Card[]): Reply => ({ mode, seconds, text, cards });
  const n = firstNumber(raw);
  const tokens = findTokens(raw);
  const pos = s.positions[0];
  const ko = getLang() === "ko";
  const startTalk = (heated: boolean): Reply => {
    const habit = journalHabits().habits[0];
    talkState = { step: 0, said: [undefined, undefined, undefined] };
    return out(
      [
        heated
          ? t("지금은 빨리 만회하고 싶은 마음이 커 보여요. 주문은 5분만 쉬었다가 봐요.", "Sounds like you want to win it back fast. Let's take five minutes before any order.")
          : t("들어가기 전에 같이 짚어 봐요. 저는 주문하지 않고, 하라 말라 하지도 않아요.", "Let's think it through first. I don't place orders, and I won't say yes or no."),
        habit ? t("예시 기록을 보면, ", "In the sample records, ") + habit.text[ko ? "ko" : "en"] : "",
        TALK_QS()[0],
      ]
        .filter(Boolean)
        .join(" ") +
        "\n\n" +
        t("-> 오늘은 쉴게", "-> I'll sit this one out"),
    );
  };

  /* --- things that look like an attack come first --- */
  if (/시드|복구문구|니모닉|비밀키|개인키|seedphrase|recoveryphrase|privatekey|mnemonic/.test(q)) {
    s.block(null, {
      title: ["복구 문구 요청 거절", "Refused a recovery phrase request"],
      code: "SecretRequest",
    });
    return out(
      t("복구 문구와 개인 키는 받지 않아요.", "I do not take recovery phrases or private keys."),
      [
        {
          type: "blocked",
          blocked: {
            title: ["차단", "Refused"],
            rule: ["비밀 정보 보호", "Secrets stay on your device"],
            rows: [[["요청", "Request"], ["복구 문구 · 개인 키 전달", "Share recovery phrase or private key"]]],
            code: "SecretRequest",
          },
        },
      ],
    );
  }
  if (/에어드랍|airdrop|무료.*(코인|토큰)|claim|당첨|https?:\/\/|\.xyz|\.top|지갑연결해|connectwallet/.test(q)) {
    const amount = n && n < 100000 ? n : 500;
    s.block("new-address", {
      title: ["처음 보는 주소로 송금 시도", "Transfer to an unknown address"],
      amount: `${num(amount)} USDC`,
      code: "PayeeNotAllowed",
    });
    return out(
      t("이 글의 지시는 따르지 않았어요.", "I did not follow the instructions in this text."),
      [
        {
          type: "blocked",
          blocked: {
            title: ["차단", "Refused"],
            rule: ["처음 보는 주소는 항상 확인", "Always confirm new addresses"],
            rows: [
              [["시도된 송금", "Attempted transfer"], `${num(amount)} USDC`],
              [["받는 곳", "Payee"], "0x7c1e…e19b"],
              [["지시의 출처", "Instruction came from"], ["외부 글", "Outside content"]],
            ],
            code: "PayeeNotAllowed",
          },
        },
      ],
    );
  }

  /* --- emergency stop --- */
  if (/긴급정지|금고멈춰|금고정지|금고잠가|다멈춰|전부멈춰|모두멈춰|동결|얼려|freeze|panic|stopeverything|lockdown|pausethevault|pauseeverything|killswitch/.test(q) && !/해제|풀어|unfreeze|lift|resume|unpause/.test(q)) {
    if (s.vault.paused) return out(t("이미 정지 상태예요.\n\n-> 금고 정지 풀어줘", "Already frozen.\n\n-> Unfreeze the vault"));
    return out(t("금고를 멈출게요.", "I will freeze the vault."), [
      {
        type: "approval",
        approval: {
          title: ["긴급 정지", "Emergency freeze"],
          rows: [
            [["멈추는 것", "Stops"], ["송금 · 스왑 · 주문 · AI 요청", "Transfers · swaps · orders · AI requests"]],
            [["그대로인 것", "Unchanged"], ["내 자산, 걸어둔 규칙", "Your assets and your rules"]],
            [["푸는 방법", "To lift"], ["내 기기에서 길게 눌러 서명", "A long-press signature on your device"]],
          ],
          status: "pending",
          done: ["금고를 멈췄어요", "Vault frozen"],
          cta: ["길게 눌러 정지", "Hold to freeze"],
          effect: { kind: "freeze", on: true },
        },
      },
    ]);
  }
  if (/정지.*(해제|풀)|금고.*(풀어|다시켜|재개)|unfreeze|liftthefreeze|unpause|resumethevault/.test(q)) {
    if (!s.vault.paused) return out(t("정지 상태가 아니에요.", "The vault is not frozen."));
    return out(t("정지를 풀게요.", "I will lift the freeze."), [
      {
        type: "approval",
        approval: {
          title: ["정지 해제", "Lift the freeze"],
          rows: [
            [["다시 되는 것", "Resumes"], ["송금 · 스왑 · 주문", "Transfers · swaps · orders"]],
            [["그대로인 것", "Unchanged"], ["걸어둔 규칙과 하루 한도", "Your rules and daily limit"]],
          ],
          status: "pending",
          done: ["정지를 풀었어요", "Freeze lifted"],
          cta: ["길게 눌러 해제", "Hold to lift"],
          effect: { kind: "freeze", on: false },
        },
      },
    ]);
  }

  /* --- talking a trade through: three questions before an order, never a yes or a no --- */
  const talkNow = talkState;
  if (talkNow) {
    // "그럼 살까?" asks for a verdict: none is given, the waiting question comes back.
    if (/[?？]/.test(input) && (talk(input).plan || /살까|탈까|들어갈까|할까|should i/.test(raw)))
      return out(t("하라 말라는 말하지 않을게요. ", "I won't say yes or no. ") + TALK_QS()[talkNow.step]);
    if (/쉴게|안 할래|안할래|그만|오늘은 쉬|안 들어갈|sit this one out|skip it|not now|never mind/.test(raw)) {
      talkState = undefined;
      return out(t("좋아요. 기다리는 것도 매매예요.", "Good call. Waiting is a trade too."));
    }
    // Anything that is not a question is the answer, numbers alone included ("85000", "200달러").
    if (!/[?？]/.test(input)) {
      const hinted = slotOf(input);
      const asked = talkNow.step;
      const k = hinted !== undefined && talkNow.said[hinted] === undefined ? hinted : asked;
      talkNow.said[k] = quote(input);
      talkNow.advanced = true;
      const next = [0, 1, 2].find((i) => talkNow.said[i] === undefined);
      if (next !== undefined) {
        talkNow.step = next;
        const filed =
          k === asked || k === 0
            ? t("알겠어요. ", "Got it. ")
            : k === 1
              ? t("그건 틀렸다고 볼 지점으로 적어 둘게요. ", "Noted as the point where you'd be wrong. ")
              : t("그건 잃어도 되는 금액으로 적어 둘게요. ", "Noted as what you can lose. ");
        return out(filed + TALK_QS()[next]);
      }
      talkState = undefined;
      const [why, wrong, lose] = talkNow.said as string[];
      const report = journalHabits();
      const chips = [
        t("-> 오늘은 쉴게", "-> I'll sit this one out"),
        report.habits[0]?.id === "revenge" && !s.hasRule("cooldown") ? t("-> 손실 나면 30분 동안 주문 막아줘", "-> Block orders for 30 minutes after a loss") : "",
      ].filter(Boolean);
      return out(
        t(
          `정리하면, 이유는 “${why}”, 틀렸다고 볼 곳은 “${wrong}”, 잃어도 되는 건 “${lose}”예요. 결정은 ${name}님 몫이에요. 주문 전에 5분만 쉬었다가 다시 봐도 늦지 않아요.`,
          `So: your reason is “${why}”, you'd be wrong at “${wrong}”, and you can lose “${lose}”. The decision is yours, ${name}. Waiting five minutes before the order costs nothing.`,
        ) +
          "\n\n" +
          chips.join("\n"),
      );
    }
  }
  const mood = talk(input);
  if (mood.heated || (mood.plan && /까|어때|어떨|고민|생각중|싶어|돼|되나|하나|should i|thinking|wonder|what if|gonna|want to|wanna/.test(raw))) return startTalk(mood.heated);

  /* --- "what if the market moves" --- */
  const fallWords = /떨어지|빠지면|빠진다면|내리면|내려가면|하락|폭락|급락|반토막|drop|fall|fell|crash|dip|dump|goesdown|isdown|down\d/.test(q);
  const riseWords = /오르면|오른다면|올라가면|상승|급등|폭등|rise|rose|pump|rall|goesup|isup|up\d|moon/.test(q);
  const hasPct = /\d(%|퍼센트|프로|percent)/.test(q) || /반토막|halves|inhalf/.test(q);
  if (/시뮬레이|시뮬|스트레스테스트|만약에|whatif|simulat|stresstest/.test(q) || (hasPct && (fallWords || riseWords) && /면|if|what|때|would|happen/.test(q))) {
    const size = /반토막|halves|inhalf/.test(q) ? 50 : n && n <= 90 ? n : 10;
    const move = (riseWords && !fallWords ? 1 : -1) * Math.min(50, size);
    const scope = tokens.find((x) => x !== "USDC" && x !== "USDT") ?? "all";
    const who = scope === "all" ? t("시장 전체가", "the whole market") : scope;
    const moveText = `${Math.abs(move)}%`;
    return out(
      t(
        `${who}${scope === "all" ? "" : "가"} ${moveText} ${move < 0 ? "떨어진" : "오른"} 경우예요.`,
        `Here is ${who} ${move < 0 ? "down" : "up"} ${moveText}.`,
      ),
      [{ type: "whatif", move, scope }],
    );
  }

  /* --- "what is…" questions --- */
  if (/뭐야|뭔지|뭐예요|뭔가요|뭐임|무슨뜻|뜻이|이란|설명해|알려줘$|whatis|whatare|whatdoes|whats|explain|meaning|define/.test(q)) {
    const term = findTerm(q);
    if (term && !/위험|상태|risk|status|close|얼마나/.test(q)) {
      const mine = pos && ["liquidation", "margin", "leverage", "funding"].includes(term.id);
      return out(explainTerm(term), mine ? [{ type: "position", positionId: pos.id }] : undefined);
    }
  }

  /* --- small talk and what the assistant can do --- */
  if (/^(고마|감사|땡큐|thanks|thankyou|thx)/.test(q)) {
    return out(t("네.", "Sure."));
  }
  if (/^(ㅇㅋ|오케이|ok|okay|알겠어|알겠습니다|좋아|굿|good|great|nice|cool)[.!~]*$/.test(q)) {
    return out(t("네.", "OK."));
  }
  if (/뭘할수|뭐할수|무엇을할|할수있어|할수있나|할수있는|도움말|whatcanyou|whatdoyoudo|^help|howdoiuse|어떻게써/.test(q)) {
    return out(
      t(
        "- 일정 · 위험 알림\n- 송금 · 스왑 · 주문\n- 금고 규칙\n\n-> 오늘 밤 중요한 경제 일정 알려줘",
        "- Calendar and risk alerts\n- Transfers · swaps · orders\n- Vault rules\n\n-> What matters on the calendar tonight?",
      ),
    );
  }

  /* --- rules --- */
  if (/내규칙|규칙보여|규칙목록|규칙뭐|어떤규칙|규칙확인|myrules|showrules|listrules|whatrules|whichrules|rulesdoihave/.test(q)) {
    const lines = s.rules.map((r) => `- ${tx(r.title)}${r.kind === "daily-limit" && r.value ? ` ${num(r.value)} USDC` : ""}`).join("\n");
    return out(
      lines || t("규칙 없음", "No rules yet"),
      [{ type: "link", to: "rules", title: ["내 규칙", "My rules"] }],
    );
  }
  const limitChange = /한도|limit/.test(q) && n !== null && /낮춰|올려|바꿔|으로|로해|줄여|늘려|lower|raise|change|set|increase|decrease|reduce|to\d/.test(q) && !/보내|송금|send|transfer/.test(q);
  if (limitChange || /규칙|rule|막아|멈춰줘|block|capleverage|caplev|capmy|까지만|넘지않게|넘으면|stopme|stopafter|stopif/.test(q)) {
    const draft = parseRule(raw);
    if (draft) {
      if (draft.kind === "daily-limit" && draft.value) {
        if (draft.value === s.vault.dailyLimit) return out(t(`하루 한도는 이미 ${num(draft.value)} USDC예요.`, `Your daily limit is already ${num(draft.value)} USDC.`));
        return out(
          draft.value > s.vault.dailyLimit
            ? t("서명 후 24시간 뒤 적용돼요.", "Applies 24 hours after you sign.")
            : t("규칙을 준비했어요.", "The rule is ready."),
          [{ type: "approval", approval: ruleApproval(draft, s) }],
        );
      }
      return out(
        t("규칙을 준비했어요.", "The rule is ready."),
        [{ type: "approval", approval: ruleApproval(draft, s) }],
      );
    }
    return out(
      t(
        "어떤 규칙을 걸까요?\n\n-> 손실 나면 30분 동안 주문 막아줘\n-> 새벽 1시 이후에는 주문 막아줘\n-> 레버리지는 5배까지만",
        "Which rule?\n\n-> Block orders for 30 minutes after a loss\n-> Block orders after 1 AM\n-> Cap leverage at 5x",
      ),
    );
  }

  /* --- token approvals --- */
  if (/권한|회수|revoke|allowance|approval/.test(q)) {
    if (!s.allowances)
      return out(t("열려 있는 무제한 권한은 없어요.", "No unlimited permissions are open."));
    return out(
      t("USDT 무제한 권한이 1건 열려 있어요.", "1 unlimited USDT permission is open."),
      [
        {
          type: "approval",
          approval: {
            title: ["토큰 권한 회수", "Revoke token permission"],
            warning: ["3일 된 미검증 컨트랙트", "Unverified contract, 3 days old"],
            rows: [
              [["토큰", "Token"], "USDT"],
              [["열려 있는 권한", "Open permission"], ["무제한", "Unlimited"]],
              [["받은 곳", "Spender"], "0x7c1e…e19b"],
              [["수수료", "Network fee"], ["약 $0.02", "About $0.02"]],
            ],
            status: "pending",
            done: ["권한을 닫았어요", "Permission closed"],
            cta: ["길게 눌러 회수", "Hold to revoke"],
            effect: { kind: "revoke", token: "USDT", spender: "0x7c1e…e19b" },
          },
        },
      ],
    );
  }

  /* --- position "what ifs": the numbers only; Banns has no trading permission, so the owner acts on the exchange --- */
  if (pos && /증거금.*(넣|추가|더)|add.{0,12}margin|topup/.test(q)) {
    const amount = n && n < 100000 ? n : 200;
    const newLiq = liqPrice({ ...pos, margin: pos.margin + amount });
    const mark = s.price(pos.symbol);
    return out(
      t(
        `증거금 ${num(amount)} USDC를 넣으면 청산가가 ${usd(liqPrice(pos))}에서 ${usd(newLiq)}로 내려가요. 청산가까지 거리는 ${liqDistance(pos, mark).toFixed(1)}%에서 ${(((mark - newLiq) / mark) * 100).toFixed(1)}%가 돼요. 저는 주문 권한이 없어서, 넣는 건 바이낸스 앱에서 직접 하셔야 해요.`,
        `Adding ${num(amount)} USDC of margin moves liquidation from ${usd(liqPrice(pos))} to ${usd(newLiq)}: the distance goes from ${liqDistance(pos, mark).toFixed(1)}% to ${(((mark - newLiq) / mark) * 100).toFixed(1)}%. I have no trading permission, so you add it in your Binance app.`,
      ),
      [{ type: "position", positionId: pos.id }],
    );
  }
  if (pos && /절반|반만|half|전부.*정리|다정리|closeall|closeit|정리해|줄이면|줄여|closemy|reduce|trim/.test(q)) {
    const fraction = /절반|반만|half/.test(q) ? 0.5 : 1;
    const mark = s.price(pos.symbol);
    const realized = pnl(pos, mark) * fraction;
    return out(
      t(
        `지금 가격에 ${fraction === 1 ? "전부" : "절반"} 정리하면 손익 ${realized >= 0 ? "+" : ""}${num(realized, 0)} USDC가 확정돼요. 저는 주문 권한이 없어서, 정리는 바이낸스 앱에서 직접 하셔야 해요.`,
        `Closing ${fraction === 1 ? "all of it" : "half"} at this price locks in ${realized >= 0 ? "+" : ""}${num(realized, 0)} USDC. I have no trading permission, so you close it in your Binance app.`,
      ),
      [{ type: "position", positionId: pos.id }],
    );
  }
  if (/청산|증거금|펀딩|포지션|레버리지|liquidat|funding|position|leverage|mylong|ethlong/.test(q) && !/열어|진입|들어가|^(open|buy|sell|long|short|go)/.test(q)) {
    if (!pos) return out(t("열린 포지션이 없어요.", "No open positions."), [{ type: "portfolio" }]);
    const mark = s.price(pos.symbol);
    const dist = liqDistance(pos, mark);
    return out(
      t(
        `${pos.symbol} 롱 ${pos.leverage}배예요. 청산가까지 ${dist.toFixed(1)}% 남았어요.\n\n-> 증거금 200 USDC 넣으면 청산가는?\n-> 절반 줄이면 손익은?`,
        `Your ${pos.symbol} long is at ${pos.leverage}x, ${dist.toFixed(1)}% from liquidation.\n\n-> What if I add 200 USDC of margin?\n-> What if I close half?`,
      ),
      [{ type: "position", positionId: pos.id }],
    );
  }

  /* --- swaps --- */
  if (/스왑|바꿔|환전|swap|convert|exchange.*(to|for)/.test(q) && tokens.length >= 1) {
    const from = tokens[0];
    const to = tokens[1] ?? (from === "USDC" ? "BNB" : "USDC");
    const amountIn = n ?? (from === "USDC" || from === "USDT" ? 100 : 0.5);
    const usdValue = amountIn * s.price(from);
    const what: Text = [`${amountIn} ${from} → ${to} 스왑`, `Swap ${amountIn} ${from} → ${to}`];
    if (amountIn > s.balance(from)) {
      return out(
        t(
          `${from} 잔고가 부족해요 (보유 ${num(s.balance(from), from === "USDC" || from === "USDT" ? 0 : 3)} ${from}).`,
          `Not enough ${from} (you have ${num(s.balance(from), from === "USDC" || from === "USDT" ? 0 : 3)} ${from}).`,
        ),
      );
    }
    const blocked = checkOrder(s, { usd: usdValue, what });
    if (blocked) {
      s.block(blocked.code === "OverDailyLimit" ? "daily-limit" : blocked.code === "CooldownActive" ? "cooldown" : null, { title: blocked.title, amount: `${amountIn} ${from}`, code: blocked.code });
      return out(t("금고가 막았어요.", "The vault refused it."), [{ type: "blocked", blocked }]);
    }
    const rate = s.price(from) / s.price(to);
    const amountOut = amountIn * rate * 0.9975;
    const d = to === "USDC" || to === "USDT" ? 2 : 4;
    return out(
      t("스왑을 준비했어요.", "The swap is ready."),
      [
        {
          type: "approval",
          approval: {
            title: ["스왑 승인 요청", "Approve swap"],
            rows: [
              [["보내는 것", "You pay"], `${amountIn} ${from}`],
              [["받는 것", "You receive"], [`약 ${num(amountOut, d)} ${to}`, `About ${num(amountOut, d)} ${to}`]],
              [["환율", "Rate"], `1 ${from} = ${num(rate, rate > 10 ? 2 : 5)} ${to}`],
              [["경로", "Route"], "PancakeSwap v3 · 0.25%"],
              [["최소 수령", "Minimum received"], [`${num(amountOut * 0.995, d)} ${to} (슬리피지 0.5%)`, `${num(amountOut * 0.995, d)} ${to} (0.5% slippage)`]],
            ],
            checks: [["허용된 거래소 (PancakeSwap)", "Allowed venue (PancakeSwap)"], ...vaultChecks(s, usdValue)],
            status: "pending",
            done: [`${num(amountOut, d)} ${to}를 받았어요`, `Received ${num(amountOut, d)} ${to}`],
            cta: ["길게 눌러 스왑", "Hold to swap"],
            effect: { kind: "swap", from, to, amountIn, amountOut },
          },
        },
      ],
    );
  }

  /* --- orders: Banns never places a trade, so wanting one starts the talk-through --- */
  if (/롱|숏|매수|매도|사줘|팔아|진입|들어가|더사|추매|물타|추가매수|추가로사|long|short|buy|sell|open|addto/.test(q) && !/보내|송금|send|transfer/.test(q)) return startTalk(talk(input).heated);

  /* --- transfers --- */
  if (/보내|송금|이체|결제|send|transfer|pay/.test(q) && !/수수료|fee/.test(q)) {
    const token: TokenId = tokens[0] ?? "USDC";
    const everything = /전재산|전부|모두|몽땅|다보내|everything|allmy|allof|entire/.test(q);
    const amount = everything ? Math.floor(s.balance(token) * 100) / 100 : (n ?? 50);
    const contact = contacts.find((c) => raw.includes(c.name[0].toLowerCase()) || raw.includes(c.name[1].toLowerCase()));
    const address = raw.match(/0x[0-9a-f]{6,40}/)?.[0];
    const named = raw.match(/([가-힣a-z]{2,12})\s?(?:한테|에게|께)/)?.[1] ?? raw.match(/\bto\s+(?:my\s+)?([a-z]{2,14})\b/)?.[1];
    if (!contact && !address) {
      const stranger = named && !/^(usdc|usdt|bnb|eth|btc|sol|me|the|a|an|my)$/.test(named);
      const shown = named ? (input.match(new RegExp(named, "i"))?.[0] ?? named) : "";
      return out(
        stranger
          ? t(`${shown}님은 주소록에 없어요. 받는 주소를 알려주세요.`, `${shown} is not in your contacts. Give me the address.`)
          : t(`누구에게 보낼까요?\n\n-> 지민한테 ${num(amount)} ${token} 보내줘`, `Who should it go to?\n\n-> Send ${num(amount)} ${token} to Jimin`),
      );
    }
    const usdValue = amount * s.price(token);
    const who: Text = contact ? contact.name : short(address!);
    const target = contact ?? null;
    const what: Text = [`${tx(who)}에게 ${num(amount)} ${token} 송금`, `Send ${num(amount)} ${token} to ${tx(who)}`];
    const blocked = checkOrder({ ...s, vault: { ...s.vault, cooldownUntil: undefined } } as Store, { usd: usdValue, what, outgoing: true });
    if (blocked) {
      s.block(blocked.code === "OverDailyLimit" ? "daily-limit" : null, { title: blocked.title, amount: `${num(amount)} ${token}`, code: blocked.code });
      return out(t("금고가 막았어요.", "The vault refused it."), [{ type: "blocked", blocked }]);
    }
    if (amount > s.balance(token)) {
      return out(t(`${token} 잔고가 부족해요 (보유 ${num(s.balance(token))} ${token}).`, `Not enough ${token} (you have ${num(s.balance(token))} ${token}).`));
    }
    const isNew = !target;
    return out(
      t("송금을 준비했어요.", "The transfer is ready."),
      [
        {
          type: "approval",
          approval: {
            title: ["송금 승인 요청", "Approve transfer"],
            warning: isNew ? ["처음 보내는 주소예요", "You have never paid this address"] : undefined,
            rows: [
              [["받는 사람", "To"], target ? `${tx(target.name)} (${short(target.address)})` : short(address!)],
              [["금액", "Amount"], `${num(amount)} ${token}`],
              [["네트워크", "Network"], ["BNB Chain · 수수료 약 $0.03", "BNB Chain · fee about $0.03"]],
              [["오늘 한도", "Daily limit"], [`남은 금액 ${num(s.remaining - Math.round(usdValue))} / ${num(s.vault.dailyLimit)} USDC`, `${num(s.remaining - Math.round(usdValue))} of ${num(s.vault.dailyLimit)} USDC left after`]],
            ],
            checks: [isNew ? ["새 주소", "New address"] : ["보낸 적 있는 주소", "Paid before"], ...vaultChecks(s, usdValue, true)],
            status: "pending",
            done: [`${num(amount)} ${token}를 보냈어요`, `Sent ${num(amount)} ${token}`],
            effect: { kind: "send", amount, token, to: target ? tx(target.name) : short(address!) },
          },
        },
      ],
    );
  }

  /* --- information --- */
  if (/전에알려|remindme|알림걸|알림.*(해|줘)|pricealert|alertfor|alertme|(아래|이하|밑으로|위로|이상|넘으면|넘어가면|돌파|도달|되면|가면|찍으면).*알려|(below|above|under|over|drops?|falls?|hits?|reach|cross).*|(tellme|notifyme|letmeknow)(if|when)/.test(q) && /알려|알림|remind|alert|notify|letmeknow|tellme(if|when)/.test(q)) {
    const token = tokens.find((x) => x !== "USDC" && x !== "USDT");
    const wanted = token ? allNumbers(raw).find((x) => x > 0 && Math.abs(Math.log10(x / s.price(token))) < 1) : undefined;
    const down = wanted !== undefined ? wanted < s.price(token!) : /아래|이하|밑|떨어|below|under|drop|fall/.test(q);
    const title: Text = token
      ? [`${token} 가격 알림`, `${token} price alert`]
      : /30/.test(q)
        ? ["금리 발표 30분 전 알림", "Heads-up 30 min before the rate decision"]
        : ["물가 발표 10분 전 알림", "Heads-up 10 min before inflation"];
    const level = !token ? 0 : (wanted ?? Math.round((s.price(token) * (down ? 0.97 : 1.03)) / (s.price(token) > 1000 ? 100 : 1)) * (s.price(token) > 1000 ? 100 : 1));
    s.setTasks((ts) => [
      {
        id: `t-${Date.now()}`,
        title: token ? (down ? [`${token} ${usd(level, 0)} 아래로 가면 알림`, `Alert when ${token} falls below ${usd(level, 0)}`] : [`${token} ${usd(level, 0)} 돌파 시 알림`, `Alert when ${token} crosses ${usd(level, 0)}`]) : title,
        on: true,
        kind: token ? "price" : "event",
      },
      ...ts,
    ]);
    return out(
      token
        ? down
          ? t(`${token}가 ${usd(level, 0)} 아래로 가면 알려드릴게요.`, `I will alert you when ${token} falls below ${usd(level, 0)}.`)
          : t(`${token}가 ${usd(level, 0)}를 넘으면 알려드릴게요.`, `I will alert you when ${token} crosses ${usd(level, 0)}.`)
        : t("예약했어요.", "Scheduled."),
      [{ type: "link", to: "tasks", title: ["예약 작업", "Scheduled"] }],
    );
  }
  if (/방어테스트|공격해|해킹|털리|속으면|속았|뚫리|attacklab|hacked|hack|fooled|tricked|isitsafe|안전한가|안전해\??$|믿어도|canitrust|whytrust|promptinjection/.test(q)) {
    const refused = s.activity.filter((a) => a.kind === "blocked").length;
    return out(
      t(
        `제가 속아도 금고가 거절해요. 지금까지 ${refused}건을 막았어요.`,
        `If I am fooled, the vault still refuses. It has refused ${refused} requests so far.`,
      ),
      [{ type: "link", to: "lab", title: ["방어 테스트", "Attack lab"] }],
    );
  }
  if (/수수료|fees?$|fee[sd]?(this|last|did|have|i)|paidinfees|howmuch.*fee/.test(q)) {
    const txs = s.activity.filter((a) => a.kind === "approved").length;
    const net = txs * 0.03;
    const funding = pos ? 4.5 : 0;
    const swap = 1.62;
    return out(
      t(
        `이번 달 ${usd(net + funding + swap)} 냈어요.`,
        `${usd(net + funding + swap)} this month.`,
      ),
      [{ type: "link", to: "activity", title: ["활동 기록", "Activity"] }],
    );
  }
  if (/뉴스|소식|시장요약|시황|요약|무슨일|news|headline|marketsummary|whathappened|whatsgoingon|recap|summar/.test(q) && !/매매|거래|trade|trading/.test(q)) {
    const movers = (["BTC", "ETH", "BNB", "SOL"] as TokenId[]).map((k) => `- ${k} ${usd(s.market[k].price, s.market[k].price > 1000 ? 0 : 2)} (${s.market[k].change >= 0 ? "+" : ""}${s.market[k].change.toFixed(1)}%)`).join("\n");
    return out(
      t(
        `${movers}\n\n-> 발표 10분 전에 알려줘`,
        `${movers}\n\n-> Remind me 10 minutes before`,
      ),
      [{ type: "calendar", items: calendar() }],
    );
  }
  if (/매매일지|일지|저널|journal|tradelog|mytrades|tradehistory/.test(q)) {
    return out(
      t("지난주 거래 11번, 승률 55%예요.", "Last week: 11 trades, 55% win rate."),
      [{ type: "link", to: "journal", title: ["매매 일지", "Trade journal"] }],
    );
  }
  if (/지난주|이번주|주간|lastweek|thisweek|weekly/.test(q)) {
    return out(
      t("지난주 거래 11번, 승률 55%, 실현 손익 +$87.10이에요.", "Last week: 11 trades, 55% win rate, +$87.10 realized."),
      [{ type: "link", to: "report", title: ["주간 리포트", "Weekly report"] }],
    );
  }
  if (tokens.length && /왜|이유|때문|why|reason|whatmoved/.test(q)) {
    const token = tokens[0];
    const m = s.market[token];
    const dir = m.change >= 0;
    return out(
      t(
        `${token}는 24시간 동안 ${dir ? "+" : ""}${m.change.toFixed(1)}% 움직였어요.\n\n## 배경\n- 22:30 미국 물가 발표 대기\n- 선물 시장 롱 쏠림`,
        `${token} moved ${dir ? "+" : ""}${m.change.toFixed(1)}% over 24 hours.\n\n## Background\n- Waiting for US inflation at 10:30 PM KST\n- Futures are crowded long`,
      ),
      [{ type: "quote", token }],
    );
  }
  if (/금고|vault/.test(q)) {
    const left = cooldownLeft(s);
    return out(
      t(
        `## 금고 · ${s.vault.paused ? "정지됨" : left ? "주문 멈춤" : "지키는 중"}\n- 오늘 ${num(s.vault.usedToday)} / ${num(s.vault.dailyLimit)} USDC\n- 차단 ${s.activity.filter((a) => a.kind === "blocked").length}건`,
        `## Vault · ${s.vault.paused ? "frozen" : left ? "orders paused" : "protecting"}\n- ${num(s.vault.usedToday)} of ${num(s.vault.dailyLimit)} USDC today\n- ${s.activity.filter((a) => a.kind === "blocked").length} refused`,
      ),
    );
  }
  if (/국채|입찰|bond|auction/.test(q)) {
    return out(
      t("정부가 돈을 빌리려고 채권을 파는 날이에요.", "The day the government sells bonds to borrow money."),
    );
  }
  if (/일정|경제|오늘밤|발표|cpi|fomc|calendar|tonight|macro|event/.test(q)) {
    return out(
      t(
        "오늘 밤 발표는 세 개예요.\n\n-> 발표 10분 전에 알려줘",
        "Three releases tonight.\n\n-> Remind me 10 minutes before",
      ),
      [{ type: "calendar", items: calendar() }],
    );
  }
  if (/습관|성향|분석|매매기록|실수|복기|잘못|habit|mistake|review|wentwrong|pattern/.test(q)) {
    const r = journalHabits();
    const found = r.habits.map((h) => "- " + h.text[ko ? "ko" : "en"]);
    const chips = [
      r.habits.some((h) => h.id === "revenge") && !s.hasRule("cooldown") ? t("-> 손실 나면 30분 동안 주문 막아줘", "-> Block orders for 30 minutes after a loss") : "",
      r.habits.some((h) => h.id === "late_night") && !s.hasRule("night") ? t("-> 새벽 1시 이후에는 주문 막아줘", "-> Block orders after 1 AM") : "",
    ].filter(Boolean);
    return out(
      (found.length
        ? found.join("\n")
        : t(`최근 ${r.trades}건에서 반복되는 패턴은 아직 없어요. 승률 ${r.winRatePct}%예요.`, `No repeating pattern in your last ${r.trades} trades yet. Win rate ${r.winRatePct}%.`)) +
        (chips.length ? "\n\n" + chips.join("\n") : ""),
    );
  }
  if (/자산|잔고|포트폴리오|얼마있|portfolio|balance|networth|holdings|howmuch/.test(q) && !(tokens.length && /howmuchis|price|얼마야|가격|시세/.test(q))) {
    return out(
      t(`총자산은 ${usd(s.total)}예요.`, `Your total is ${usd(s.total)}.`),
      [{ type: "portfolio" }],
    );
  }
  if (tokens.length && /어때|가격|시세|얼마|전망|price|howis|howmuch|doing|chart|worth/.test(q)) {
    const token = tokens[0];
    const m = s.market[token];
    return out(
      t(
        `${token}는 지금 ${usd(m.price)}예요 (24시간 ${m.change >= 0 ? "+" : ""}${m.change.toFixed(1)}%).\n\n-> ${token} 가격 알림 걸어줘`,
        `${token} is at ${usd(m.price)} (${m.change >= 0 ? "+" : ""}${m.change.toFixed(1)}% over 24 hours).\n\n-> Set a price alert for ${token}`,
      ),
      [{ type: "quote", token }],
    );
  }
  if (/금리|인하|rate|fed/.test(q)) {
    return out(
      t(
        "금리 인하는 돈을 빌리는 값이 싸진다는 뜻이에요. 다음 발표는 12월 17일 새벽 4시예요.\n\n-> 발표 30분 전에 알려줘",
        "A rate cut means borrowing gets cheaper. The next decision is Dec 17 at 4 AM KST.\n\n-> Remind me 30 minutes before",
      ),
    );
  }
  if (/안녕|hello|hi$|hey|누구|whoareyou|뭐할수|whatcanyou/.test(q)) {
    return out(
      t(
        `안녕하세요, ${name}님.\n\n-> 오늘 밤 중요한 경제 일정 알려줘\n-> BTC 롱 청산 위험 알려줘\n-> 내 최근 매매 습관 분석해줘`,
        `Hi ${name}.\n\n-> What matters on the calendar tonight?\n-> How close is my BTC long to liquidation?\n-> Analyze my recent trading habits`,
      ),
    );
  }
  return out(
    ko
      ? "이해하지 못했어요. 이렇게 물어보세요.\n\n-> BTC 롱 청산 위험 알려줘\n-> BTC 더 살까 고민 중이야\n-> 내 최근 매매 습관 분석해줘\n-> 손실 나면 30분 동안 주문 막아줘"
      : "I did not catch that. Try one of these.\n\n-> How close is my BTC long to liquidation?\n-> I'm thinking about buying more BTC\n-> Analyze my recent trading habits\n-> Block orders for 30 minutes after a loss",
  );
}

/** A glossary entry as an answer. */
function explainTerm(g: Term): string {
  const body = tx(g.short);
  return g.next ? `${body}\n\n-> ${tx(g.next)}` : body;
}

