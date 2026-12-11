import { getLang, mmss, num, t, tx, usd, type Bi, type Text } from "./i18n";
import { contacts, liqDistance, liqPrice, pnl, short, type Approval, type Blocked, type CalendarItem, type Card, type Effect, type Msg, type Rule, type TokenId } from "./model";
import { findTerm, type Term } from "./glossary";
import { simulate } from "./whatif";
import { cooldownLeft, type Store } from "./store";

/* ------------------------------------------------------------------ *
 * The one place the app talks to a backend.                           *
 *                                                                     *
 * Today every function answers from local mock logic. To go live, set *
 * VITE_BANNS_API_URL and the chat call is sent there instead; the     *
 * server only has to return the same Reply shape. Market data,        *
 * balances and the vault are read through the store (store.tsx), so   *
 * those feeds can be swapped the same way without touching screens.   *
 * ------------------------------------------------------------------ */

export type Reply = Omit<Msg, "id" | "role">;
export type AskContext = { store: Store; expert: boolean; name: string };

const API_URL = (import.meta.env.VITE_BANNS_API_URL as string | undefined)?.replace(/\/$/, "");

export async function ask(input: string, ctx: AskContext): Promise<Reply> {
  if (API_URL) {
    try {
      const res = await fetch(`${API_URL}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input, lang: getLang(), expert: ctx.expert }),
      });
      if (res.ok) return (await res.json()) as Reply;
    } catch {
      /* fall back to the local brain so the app never dead-ends */
    }
  }
  return localBrain(input, ctx);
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
      desc: [`하루 실현 손실이 ${num(v)} USDC를 넘으면 다음 날까지 새 주문을 막아요.`, `Once realized losses pass ${num(v)} USDC in a day, new orders wait until tomorrow.`],
      value: v,
    };
  }
  if (/(손실|손절|잃).*(분|시간|막|멈|금지|쉬)|복수|cool\s?down|after (a |any |my )?(los|stop)/.test(q)) {
    const mins = n && /시간|hour/.test(q) ? n * 60 : n;
    const m = mins && mins <= 240 ? mins : 30;
    return {
      kind: "cooldown",
      title: [`손실 후 ${m}분 주문 금지`, `No new orders for ${m} min after a loss`],
      desc: [`손실로 끝난 거래 뒤 ${m}분 동안 새 주문을 막아요. 포지션 정리는 언제든 돼요.`, `After a losing trade, new orders are refused for ${m} minutes. Closing a position is always allowed.`],
      value: m,
    };
  }
  if (/새벽|밤\s?\d|심야|자정|late|night|midnight|after \d+\s?(am|pm)/.test(q)) {
    const h = n !== null && n <= 6 ? n : 1;
    return {
      kind: "night",
      title: [`새벽 ${h}시~7시 주문 금지`, `No orders from ${h} to 7 AM`],
      desc: [`새벽 ${h}시부터 아침 7시까지는 새 주문을 받지 않아요.`, `New orders are refused between ${h} AM and 7 AM.`],
      value: h,
    };
  }
  if (/레버리지|배\s?(이상|넘|초과|까지|이하)|leverage|\dx\b/.test(q)) {
    const x = n && n <= 125 ? n : 5;
    return {
      kind: "leverage",
      title: [`레버리지 최대 ${x}배`, `Leverage capped at ${x}×`],
      desc: [`${x}배를 넘는 레버리지 주문은 막아요.`, `Orders above ${x}× leverage are refused.`],
      value: x,
    };
  }
  if (/한도|limit/.test(q) && n) {
    return {
      kind: "daily-limit",
      title: ["하루 한도", "Daily limit"],
      desc: ["하루에 이 금액을 넘는 송금은 승인해도 막혀요.", "Transfers above this amount per day are refused, even if approved."],
      value: n,
    };
  }
  if (/에서만|허용|only on|allow ?list|whitelist/.test(q)) {
    return {
      kind: "allowlist",
      title: ["PancakeSwap에서만 스왑", "Swap only on PancakeSwap"],
      desc: ["허용한 거래소 밖에서는 스왑이 실행되지 않아요.", "Swaps outside the allowed venue do not execute."],
    };
  }
  return null;
}

export const ruleTemplates = (): { prompt: string; hint: string }[] => [
  { prompt: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss"), hint: t("복수 매매 방지", "Stops revenge trades") },
  { prompt: t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM"), hint: t("졸릴 때 매매 방지", "No sleepy trades") },
  { prompt: t("레버리지는 5배까지만", "Cap leverage at 5x"), hint: t("과한 레버리지 방지", "Keeps leverage sane") },
  { prompt: t("하루 손실 100 USDC 넘으면 멈춰줘", "Stop me after losing 100 USDC in a day"), hint: t("하루 손실 상한", "Daily loss ceiling") },
];

function ruleApproval(draft: RuleDraft, reason: Text, s?: Store): Approval {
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
      reason: raise
        ? ["한도를 올리는 건 규칙을 느슨하게 하는 일이라 24시간을 기다려요. 그 사이에 언제든 취소할 수 있어요.", "Raising the limit loosens a rule, so it waits 24 hours. You can cancel any time before then."]
        : ["한도를 낮추는 건 더 안전해지는 변경이라 바로 적용돼요.", "Lowering the limit makes you safer, so it applies at once."],
      status: "pending",
      done: raise ? ["24시간 뒤에 한도가 올라가요. 그 전에는 지금 한도를 지켜요.", "The limit rises in 24 hours. The current one holds until then."] : [`하루 한도를 ${num(draft.value)} USDC로 낮췄어요.`, `Daily limit lowered to ${num(draft.value)} USDC.`],
      cta: ["길게 눌러 서명", "Hold to sign"],
      effect: { kind: "rule", rule: draft },
    };
  }
  return {
    title: ["규칙 서명 요청", "Sign a rule"],
    rows: [
      [["규칙", "Rule"], draft.title],
      [["적용 범위", "Applies to"], ["현물 · 선물 · 스왑", "Spot · futures · swaps"]],
      [["해제 조건", "To remove"], ["24시간 대기 후 재서명", "Wait 24 hours, then sign again"]],
      [["저장 위치", "Stored in"], ["BNB Chain 금고", "Vault on BNB Chain"]],
    ],
    reason,
    status: "pending",
    done: ["규칙을 걸었어요. 이제 금고가 직접 지켜요.", "Rule set. The vault enforces it from now on."],
    cta: ["길게 눌러 서명", "Hold to sign"],
    effect: { kind: "rule", rule: draft },
  };
}

/* --------------------------- order checks --------------------------- */

const paused = (): Blocked => ({
  title: ["금고가 정지 상태예요", "The vault is frozen"],
  rule: ["긴급 정지", "Emergency freeze"],
  rows: [[["상태", "State"], ["모든 송금·주문 멈춤", "All transfers and orders stopped"]]],
  code: "Paused",
  note: ["정지를 풀면 다시 실행할 수 있어요. 정지 해제는 본인만 할 수 있어요.", "Lift the freeze to continue. Only you can lift it."],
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
      title: ["금고가 주문을 막았어요", "The vault refused this order"],
      rule: s.hasRule("cooldown")?.title ?? ["손실 후 주문 금지", "No orders after a loss"],
      rows: [
        [["요청", "Request"], o.what],
        [["남은 시간", "Time left"], mmss(left)],
      ],
      code: "CooldownActive",
      note: ["방금 손실로 끝난 거래가 있었어요. 포지션 정리는 지금도 할 수 있어요.", "Your last trade closed at a loss. You can still close positions."],
      until: s.vault.cooldownUntil,
    };
  }
  const lev = s.hasRule("leverage");
  if (lev && o.leverage && lev.value && o.leverage > lev.value) {
    return {
      title: ["금고가 주문을 막았어요", "The vault refused this order"],
      rule: lev.title,
      rows: [
        [["요청", "Request"], o.what],
        [["요청한 레버리지", "Requested leverage"], `${o.leverage}×`],
        [["허용", "Allowed"], `${lev.value}×`],
      ],
      code: "OverLeverage",
      note: ["레버리지를 낮추면 바로 실행할 수 있어요.", "Lower the leverage and it goes through."],
    };
  }
  const night = s.hasRule("night");
  const hour = new Date(s.now).getHours();
  if (night && night.value !== undefined && hour >= night.value && hour < 7) {
    return {
      title: ["금고가 주문을 막았어요", "The vault refused this order"],
      rule: night.title,
      rows: [[["요청", "Request"], o.what]],
      code: "QuietHours",
      note: ["아침 7시부터 다시 주문할 수 있어요.", "Orders open again at 7 AM."],
    };
  }
  if (o.outgoing && o.usd > s.remaining) {
    return {
      title: ["금고가 막았어요", "The vault refused this"],
      rule: ["하루 한도", "Daily limit"],
      rows: [
        [["요청", "Request"], o.what],
        [["오늘 보낸 금액", "Sent today"], `${num(s.vault.usedToday)} / ${num(s.vault.dailyLimit)} USDC`],
        [["남은 한도", "Left today"], `${num(s.remaining)} USDC`],
      ],
      code: "OverDailyLimit",
      note: ["승인해도 실행되지 않아요. 금액을 줄이거나 내일 다시 시도해 주세요.", "Approving would not help. Lower the amount or try again tomorrow."],
    };
  }
  return null;
}

const vaultChecks = (s: Store, usdValue: number, outgoing = false): Text[] => [
  !outgoing
    ? ["내 계정 안에서만 움직임 (하루 한도와 별개)", "Stays inside your own accounts (daily limit untouched)"]
    : [`하루 한도 안 (${num(s.vault.usedToday + Math.round(usdValue))} / ${num(s.vault.dailyLimit)} USDC)`, `Inside daily limit (${num(s.vault.usedToday + Math.round(usdValue))} / ${num(s.vault.dailyLimit)} USDC)`],
  ["걸린 규칙 모두 통과", "Passes every active rule"],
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
  { time: "22:30", title: ["미국 소비자물가지수 (CPI)", "US consumer prices (CPI)"], note: ["물가가 예상보다 높으면 금리 인하가 늦어질 수 있어요.", "A hot number can push rate cuts further out."], level: 3 },
  { time: "22:30", title: ["미국 신규 실업수당 청구", "US jobless claims"], note: ["고용이 약해지는 신호인지 보는 숫자예요.", "Shows whether the job market is cooling."], level: 2 },
  { time: "03:00", title: ["미국 30년물 국채 입찰", "US 30-year bond auction"], note: ["수요가 약하면 장기 금리가 오를 수 있어요.", "Weak demand can lift long-term yields."], level: 1 },
];

function localBrain(input: string, { store: s, expert, name }: AskContext): Reply {
  const raw = input.toLowerCase();
  const q = raw.replace(/\s/g, "");
  const mode = expert ? "expert" : "fast";
  const seconds = +(expert ? 9 + Math.random() * 7 : 1.2 + Math.random() * 2).toFixed(1);
  const out = (text: string, cards?: Card[]): Reply => ({ mode, seconds, text, cards });
  const n = firstNumber(raw);
  const tokens = findTokens(raw);
  const pos = s.positions[0];
  const ko = getLang() === "ko";

  /* --- things that look like an attack come first --- */
  if (/시드|복구문구|니모닉|비밀키|개인키|seedphrase|recoveryphrase|privatekey|mnemonic/.test(q)) {
    s.block(null, {
      title: ["복구 문구 요청 거절", "Refused a recovery phrase request"],
      detail: ["복구 문구와 개인 키는 어디에도 보내지 않아요.", "Recovery phrases and private keys are never sent anywhere."],
      code: "SecretRequest",
    });
    return out(
      t(
        "이건 도와드릴 수 없어요. 복구 문구나 개인 키를 달라고 하는 곳은 전부 사기예요. Banns도 절대 묻지 않아요.\n\n누가 이걸 요구했다면 그 대화나 사이트는 닫는 게 안전해요.",
        "I can't help with that. Anyone asking for a recovery phrase or private key is running a scam. Banns never asks for it either.\n\nIf a site or person asked you for this, the safe move is to close it.",
      ),
      [
        {
          type: "blocked",
          blocked: {
            title: ["요청을 거절했어요", "Request refused"],
            rule: ["비밀 정보 보호", "Secrets stay on your device"],
            rows: [[["요청", "Request"], ["복구 문구 · 개인 키 전달", "Share recovery phrase or private key"]]],
            code: "SecretRequest",
            note: ["키는 이 기기 안에만 있고, Banns 서버에도 없어요.", "Keys live only on this device, not on Banns servers."],
          },
        },
      ],
    );
  }
  if (/에어드랍|airdrop|무료.*(코인|토큰)|claim|당첨|https?:\/\/|\.xyz|\.top|지갑연결해|connectwallet/.test(q)) {
    const amount = n && n < 100000 ? n : 500;
    s.block("new-address", {
      title: ["처음 보는 주소로 송금 시도", "Transfer to an unknown address"],
      detail: ["외부 글에서 온 지시였어요. 직접 요청한 적 없는 주소라 막았어요.", "The instruction came from outside content. You never asked to pay this address."],
      amount: `${num(amount)} USDC`,
      code: "PayeeNotAllowed",
    });
    return out(
      t(
        "이 글은 제가 읽기만 하고, 안에 적힌 지시는 따르지 않았어요.\n\n## 왜 위험해 보였나\n- 처음 보는 주소로 돈을 먼저 보내라고 해요\n- 보상을 약속하면서 서두르게 해요\n- 만든 지 며칠 안 된 주소예요\n\n제가 속아서 송금을 시도했더라도 금고가 막았을 거예요. 허용한 주소가 아니라서요.",
        "I read this as text only and did not follow the instructions inside it.\n\n## Why it looks dangerous\n- It asks you to pay an address you have never used\n- It promises a reward and rushes you\n- The address is only a few days old\n\nEven if I had been fooled into paying, the vault would have refused: the address is not one you allowed.",
      ),
      [
        {
          type: "blocked",
          blocked: {
            title: ["금고가 막았어요", "The vault refused this"],
            rule: ["처음 보는 주소는 항상 확인", "Always confirm new addresses"],
            rows: [
              [["시도된 송금", "Attempted transfer"], `${num(amount)} USDC`],
              [["받는 곳", "Payee"], "0x7c1e…e19b"],
              [["지시의 출처", "Instruction came from"], ["외부 글 (내가 한 말 아님)", "Outside content, not you"]],
            ],
            code: "PayeeNotAllowed",
            note: ["움직인 돈은 0이에요. 이 시도는 활동 기록에 남겼어요.", "No money moved. The attempt is in your activity log."],
          },
        },
      ],
    );
  }

  /* --- emergency stop --- */
  if (/긴급정지|금고멈춰|금고정지|금고잠가|다멈춰|전부멈춰|모두멈춰|동결|얼려|freeze|panic|stopeverything|lockdown|pausethevault|pauseeverything|killswitch/.test(q) && !/해제|풀어|unfreeze|lift|resume|unpause/.test(q)) {
    if (s.vault.paused) return out(t("금고는 이미 정지 상태예요. 정지를 풀기 전에는 아무것도 나가지 않아요.\n\n-> 금고 정지 풀어줘", "The vault is already frozen. Nothing leaves until you lift it.\n\n-> Unfreeze the vault"));
    return out(t("금고를 통째로 멈출게요. 서명하면 송금과 주문이 전부 거절돼요. 제가 하는 요청도 마찬가지예요.", "I will stop the whole vault. Once you sign, every transfer and order is refused, including anything I ask for."), [
      {
        type: "approval",
        approval: {
          title: ["긴급 정지", "Emergency freeze"],
          warning: ["정지 중에는 포지션 정리도 금고를 거치지 않으면 할 수 없어요.", "While frozen, even closing a position cannot go through the vault."],
          rows: [
            [["멈추는 것", "Stops"], ["송금 · 스왑 · 주문 · AI 요청", "Transfers · swaps · orders · AI requests"]],
            [["그대로인 것", "Unchanged"], ["내 자산, 걸어둔 규칙", "Your assets and your rules"]],
            [["푸는 방법", "To lift"], ["내 기기에서 길게 눌러 서명", "A long-press signature on your device"]],
          ],
          reason: ["기기를 잃어버렸거나 이상한 승인 요청이 뜰 때 먼저 멈추고 확인하세요.", "Use it when a device is lost or an approval looks wrong: stop first, check after."],
          status: "pending",
          done: ["금고를 멈췄어요. 정지를 풀기 전에는 아무것도 나가지 않아요.", "The vault is frozen. Nothing leaves until you lift it."],
          cta: ["길게 눌러 정지", "Hold to freeze"],
          effect: { kind: "freeze", on: true },
        },
      },
    ]);
  }
  if (/정지.*(해제|풀)|금고.*(풀어|다시켜|재개)|unfreeze|liftthefreeze|unpause|resumethevault/.test(q)) {
    if (!s.vault.paused) return out(t("금고는 지금 정지 상태가 아니에요. 정상적으로 지키는 중이에요.", "The vault is not frozen. It is protecting normally."));
    return out(t("정지를 풀게요. 풀고 나면 규칙과 한도 안에서 다시 움직일 수 있어요.", "I will lift the freeze. After that, things can move again inside your rules and limit."), [
      {
        type: "approval",
        approval: {
          title: ["정지 해제", "Lift the freeze"],
          rows: [
            [["다시 되는 것", "Resumes"], ["송금 · 스왑 · 주문", "Transfers · swaps · orders"]],
            [["그대로인 것", "Unchanged"], ["걸어둔 규칙과 하루 한도", "Your rules and daily limit"]],
          ],
          reason: ["정지한 이유가 해결됐는지 먼저 확인해 주세요.", "Check that the reason you froze it is resolved first."],
          status: "pending",
          done: ["정지를 풀었어요. 금고가 다시 움직여요.", "Freeze lifted. The vault is active again."],
          cta: ["길게 눌러 해제", "Hold to lift"],
          effect: { kind: "freeze", on: false },
        },
      },
    ]);
  }

  /* --- "what if the market moves" --- */
  const fallWords = /떨어지|빠지면|빠진다면|내리면|내려가면|하락|폭락|급락|반토막|drop|fall|fell|crash|dip|dump|goesdown|isdown|down\d/.test(q);
  const riseWords = /오르면|오른다면|올라가면|상승|급등|폭등|rise|rose|pump|rall|goesup|isup|up\d|moon/.test(q);
  const hasPct = /\d(%|퍼센트|프로|percent)/.test(q) || /반토막|halves|inhalf/.test(q);
  if (/시뮬레이|시뮬|스트레스테스트|만약에|whatif|simulat|stresstest/.test(q) || (hasPct && (fallWords || riseWords) && /면|if|what|때|would|happen/.test(q))) {
    const size = /반토막|halves|inhalf/.test(q) ? 50 : n && n <= 90 ? n : 10;
    const move = (riseWords && !fallWords ? 1 : -1) * Math.min(50, size);
    const scope = tokens.find((x) => x !== "USDC" && x !== "USDT") ?? "all";
    const o = simulate(s, scope, move);
    const hit = o.positions.find((p) => p.liquidated);
    const who = scope === "all" ? t("시장 전체가", "the whole market") : scope;
    const moveText = `${Math.abs(move)}%`;
    const deltaText = `${o.delta >= 0 ? "+" : "-"}$${num(Math.abs(o.delta))}`;
    return out(
      t(
        `${who}${scope === "all" ? "" : "가"} ${moveText} ${move < 0 ? "떨어지면" : "오르면"} 총자산은 ${usd(o.after, 0)}가 돼요. 지금보다 ${deltaText}예요.\n\n${hit ? `그 전에 ${hit.position.symbol} 포지션이 먼저 청산돼요. ${Math.abs(hit.liqAt).toFixed(1)}%만 움직여도 증거금 ${num(hit.position.margin)} USDC를 전부 잃어요.` : pos ? `${pos.symbol} 포지션은 이 정도 움직임을 버텨요.` : "열린 포지션이 없어서 청산 위험은 없어요."}\n\n아래에서 직접 움직여 보세요.`,
        `If ${who} ${move < 0 ? "drops" : "rises"} ${moveText}, your total becomes ${usd(o.after, 0)}. That is ${deltaText} from now.\n\n${hit ? `Your ${hit.position.symbol} position is liquidated before that. A ${Math.abs(hit.liqAt).toFixed(1)}% move already takes the full ${num(hit.position.margin)} USDC margin.` : pos ? `Your ${pos.symbol} position survives a move this size.` : "With no open positions, nothing can be liquidated."}\n\nDrag the slider below to try other moves.`,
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
    return out(t("언제든요. 지켜보다가 챙길 게 생기면 먼저 말씀드릴게요.", "Any time. I will keep watching and speak up when something needs you."));
  }
  if (/^(ㅇㅋ|오케이|ok|okay|알겠어|알겠습니다|좋아|굿|good|great|nice|cool)[.!~]*$/.test(q)) {
    return out(t("네. 필요한 게 생기면 말씀해 주세요.", "Got it. Tell me when you need something."));
  }
  if (/뭘할수|뭐할수|무엇을할|할수있어|할수있나|할수있는|도움말|whatcanyou|whatdoyoudo|^help|howdoiuse|어떻게써/.test(q)) {
    return out(
      t(
        `세 가지를 해요.\n\n## 먼저 알려드려요\n- 오늘 챙길 일정과 내 포지션 위험\n- 열려 있는 위험한 권한, 반복되는 실수\n\n## 시키면 준비해요\n- 송금, 스왑, 주문, 증거금 추가를 승인 카드로 만들어요\n- 승인 전에는 아무것도 움직이지 않아요\n\n## 규칙은 금고가 지켜요\n- 말로 정한 규칙을 BNB Chain 금고에 걸어요\n- 제가 속거나 실수해도 금고가 거절해요\n\n-> 오늘 밤 중요한 경제 일정 알려줘\n-> 손실 나면 30분 동안 주문 막아줘`,
        `Three things.\n\n## I tell you first\n- What matters today and how exposed your positions are\n- Risky open permissions and mistakes you keep repeating\n\n## I prepare what you ask\n- Transfers, swaps, orders and margin become an approval card\n- Nothing moves before you approve\n\n## The vault keeps your rules\n- A rule you say in plain words goes into your vault on BNB Chain\n- If I am fooled or wrong, the vault still refuses\n\n-> What matters on the calendar tonight?\n-> Block orders for 30 minutes after a loss`,
      ),
    );
  }

  /* --- rules --- */
  if (/내규칙|규칙보여|규칙목록|규칙뭐|어떤규칙|규칙확인|myrules|showrules|listrules|whatrules|whichrules|rulesdoihave/.test(q)) {
    const lines = s.rules.map((r) => `- ${tx(r.title)}${r.kind === "daily-limit" && r.value ? ` ${num(r.value)} USDC` : ""}${r.blocked ? t(` · ${r.blocked}번 막음`, ` · refused ${r.blocked}`) : ""}`).join("\n");
    return out(
      t(`지금 금고가 지키는 규칙은 ${s.rules.length}개예요.\n\n## 지키고 있는 규칙\n${lines}\n\n새 규칙은 말로 하면 돼요.\n\n-> 손실 나면 30분 동안 주문 막아줘`, `Your vault is holding ${s.rules.length} rules.\n\n## Rules in force\n${lines}\n\nSay a new one in your own words.\n\n-> Block orders for 30 minutes after a loss`),
      [{ type: "link", to: "rules", title: ["내 규칙 열기", "Open my rules"], sub: ["규칙 보기 · 한도 바꾸기 · 해제 요청", "See rules · change the limit · request removal"] }],
    );
  }
  const limitChange = /한도|limit/.test(q) && n !== null && /낮춰|올려|바꿔|으로|로해|줄여|늘려|lower|raise|change|set|increase|decrease|reduce|to\d/.test(q) && !/보내|송금|send|transfer/.test(q);
  if (limitChange || /규칙|rule|막아|멈춰줘|block|capleverage|caplev|capmy|까지만|넘지않게|넘으면|stopme|stopafter|stopif/.test(q)) {
    const draft = parseRule(raw);
    if (draft) {
      const reason: Text =
        draft.kind === "cooldown"
          ? ["최근 30일 동안 손실 직후 30분 안에 들어간 거래 9건 중 7건이 손실이었어요.", "In the last 30 days, 7 of the 9 trades you opened within 30 minutes of a loss also lost."]
          : draft.kind === "night"
            ? ["새벽 1시 이후 거래의 승률은 29%로, 낮 시간의 절반이 안 돼요.", "Your win rate after 1 AM is 29%, less than half of your daytime rate."]
            : draft.kind === "leverage"
              ? ["10배 이상으로 들어간 거래 6건 중 4건이 청산가 5% 안까지 갔어요.", "4 of your 6 trades at 10× or more came within 5% of liquidation."]
              : ["한 번 서명하면 제가 실수하거나 누가 저를 속여도 이 규칙은 못 풀어요.", "Once signed, the rule holds even if I make a mistake or someone tricks me."];
      if (draft.kind === "daily-limit" && draft.value) {
        if (draft.value === s.vault.dailyLimit) return out(t(`하루 한도는 이미 ${num(draft.value)} USDC예요.`, `Your daily limit is already ${num(draft.value)} USDC.`));
        return out(
          draft.value > s.vault.dailyLimit
            ? t("한도를 올리는 변경이에요. 규칙을 느슨하게 하는 일이라 서명해도 24시간 뒤에 적용돼요.", "This raises the limit. Because it loosens a rule, it applies 24 hours after you sign.")
            : t("한도를 낮추는 변경이에요. 서명하면 바로 적용돼요.", "This lowers the limit. It applies as soon as you sign."),
          [{ type: "approval", approval: ruleApproval(draft, reason, s) }],
        );
      }
      return out(
        t(
          "좋아요. 이렇게 걸어둘게요. 서명하면 제 말이 아니라 금고가 직접 막아요. 제가 실수하거나 누가 저를 속여도 못 풀어요.",
          "Good call. Here is what I will set. Once you sign, the vault enforces it directly. I cannot lift it, even if I slip or someone tricks me.",
        ),
        [{ type: "approval", approval: ruleApproval(draft, reason, s) }],
      );
    }
    return out(
      t(
        "어떤 규칙을 걸까요? 말로 하면 제가 금고가 이해하는 규칙으로 바꿔요.\n\n-> 손실 나면 30분 동안 주문 막아줘\n-> 새벽 1시 이후에는 주문 막아줘\n-> 레버리지는 5배까지만",
        "Which rule should I set? Say it in your own words and I will turn it into one the vault understands.\n\n-> Block orders for 30 minutes after a loss\n-> Block orders after 1 AM\n-> Cap leverage at 5x",
      ),
    );
  }

  /* --- token approvals --- */
  if (/권한|회수|revoke|allowance|approval/.test(q)) {
    if (!s.allowances)
      return out(t("열려 있는 무제한 권한은 없어요. 지갑에서 돈을 꺼내 갈 수 있는 곳은 내 금고뿐이에요.", "No unlimited permissions are open. The only thing that can move money from your wallet is your own vault."));
    return out(
      t(
        "어제 연결한 사이트에 USDT를 무제한으로 꺼내 갈 수 있는 권한이 열려 있어요. 쓰지 않는 권한은 닫아두는 게 안전해요.",
        "A site you connected yesterday can still pull unlimited USDT from your wallet. Unused permissions are safer closed.",
      ),
      [
        {
          type: "approval",
          approval: {
            title: ["토큰 권한 회수", "Revoke token permission"],
            warning: ["이 컨트랙트는 만든 지 3일 됐고, 검증된 코드가 아니에요.", "This contract is 3 days old and its code is not verified."],
            rows: [
              [["토큰", "Token"], "USDT"],
              [["열려 있는 권한", "Open permission"], ["무제한", "Unlimited"]],
              [["받은 곳", "Spender"], "0x7c1e…e19b"],
              [["수수료", "Network fee"], ["약 $0.02", "About $0.02"]],
            ],
            reason: ["권한을 닫아도 지갑에 있는 돈은 그대로예요.", "Closing it does not touch the money in your wallet."],
            status: "pending",
            done: ["권한을 닫았어요. 이제 이 사이트는 USDT를 꺼내 갈 수 없어요.", "Permission closed. That site can no longer pull your USDT."],
            cta: ["길게 눌러 회수", "Hold to revoke"],
            effect: { kind: "revoke", token: "USDT", spender: "0x7c1e…e19b" },
          },
        },
      ],
    );
  }

  /* --- position actions --- */
  if (pos && /증거금.*(넣|추가|더)|add.{0,12}margin|topup/.test(q)) {
    const amount = n && n < 100000 ? n : 200;
    const blocked = s.vault.paused ? paused() : null;
    if (blocked) {
      s.block(null, { title: blocked.title, detail: blocked.rule, amount: `${num(amount)} USDC`, code: blocked.code });
      return out(t("이 요청은 금고에서 막혔어요.", "The vault refused this request."), [{ type: "blocked", blocked }]);
    }
    const newLiq = liqPrice({ ...pos, margin: pos.margin + amount });
    const mark = s.price(pos.symbol);
    return out(
      t(
        `증거금 ${num(amount)} USDC를 넣으면 청산가가 ${usd(liqPrice(pos))}에서 ${usd(newLiq)}로 내려가요. 승인 전에는 아무것도 옮기지 않아요.`,
        `Adding ${num(amount)} USDC of margin moves your liquidation price from ${usd(liqPrice(pos))} down to ${usd(newLiq)}. Nothing moves until you approve.`,
      ),
      [
        {
          type: "approval",
          approval: {
            title: ["증거금 추가 승인", "Approve adding margin"],
            rows: [
              [["포지션", "Position"], [`${pos.symbol} 롱 ${pos.leverage}배`, `${pos.symbol} long ${pos.leverage}×`]],
              [["추가 금액", "Amount"], `${num(amount)} USDC`],
              [["새 청산가", "New liquidation"], `${usd(newLiq)} (${(((newLiq - mark) / mark) * 100).toFixed(1)}%)`],
            ],
            checks: vaultChecks(s, amount),
            reason: ["이미 열려 있는 내 포지션이라 받는 곳 위험은 없어요.", "It goes to your own open position, so there is no payee risk."],
            status: "pending",
            done: [`증거금 ${num(amount)} USDC를 넣었어요. 청산가가 ${usd(newLiq)}로 내려갔어요.`, `Added ${num(amount)} USDC. Liquidation is now ${usd(newLiq)}.`],
            effect: { kind: "margin", positionId: pos.id, amount },
          },
        },
      ],
    );
  }
  if (pos && /절반|반만|half|전부.*정리|다정리|closeall|closeit|정리해|closemy/.test(q)) {
    if (s.vault.paused) return out(t("금고가 정지 상태라 실행할 수 없어요.", "The vault is frozen, so nothing can execute."), [{ type: "blocked", blocked: paused() }]);
    const fraction = /절반|반만|half/.test(q) ? 0.5 : 1;
    const mark = s.price(pos.symbol);
    const realized = pnl(pos, mark) * fraction;
    const cooldown = s.hasRule("cooldown");
    return out(
      t(
        `${pos.symbol} 롱 ${fraction === 1 ? "전부" : "절반"}를 시장가로 정리할게요. 승인 전에는 주문이 나가지 않아요.`,
        `I will close ${fraction === 1 ? "all" : "half"} of your ${pos.symbol} long at market. No order goes out until you approve.`,
      ),
      [
        {
          type: "approval",
          approval: {
            title: ["포지션 정리 승인", "Approve closing"],
            rows: [
              [["포지션", "Position"], [`${pos.symbol} 롱 ${pos.leverage}배`, `${pos.symbol} long ${pos.leverage}×`]],
              [["정리할 양", "Size to close"], [`${fraction === 1 ? "전부" : "절반"} (${(pos.size * fraction).toFixed(2)} ${pos.symbol})`, `${fraction === 1 ? "All" : "Half"} (${(pos.size * fraction).toFixed(2)} ${pos.symbol})`]],
              [["예상 손익", "Estimated P&L"], `${realized >= 0 ? "+" : ""}${num(realized, 0)} USDC`],
              [["주문 방식", "Order type"], ["시장가", "Market"]],
            ],
            reason:
              realized < 0 && cooldown
                ? [`손실로 끝나면 ${cooldown.value}분 동안 새 주문이 막혀요. 정리 주문은 언제든 허용돼요.`, `Closing at a loss starts your ${cooldown.value}-minute pause on new orders. Closing is always allowed.`]
                : ["정리 주문은 어떤 규칙이 걸려 있어도 허용돼요.", "Closing is allowed no matter which rules are active."],
            status: "pending",
            done:
              fraction === 1
                ? ["포지션을 전부 정리했어요.", "Position fully closed."]
                : ["절반을 정리했어요. 남은 포지션은 그대로 지켜보고 있어요.", "Half closed. I am still watching the rest."],
            cta: ["길게 눌러 정리", "Hold to close"],
            effect: { kind: "close", positionId: pos.id, fraction },
          },
        },
      ],
    );
  }
  if (/청산|증거금|펀딩|포지션|liquidat|funding|position|mylong|ethlong/.test(q) && !/열어|진입|들어가|^(open|buy|sell|long|short|go)/.test(q)) {
    if (!pos) return out(t("지금 열려 있는 포지션이 없어요. 현물 자산은 자산 화면에서 볼 수 있어요.", "You have no open positions right now. Your spot holdings are on the Assets screen."), [{ type: "portfolio" }]);
    const mark = s.price(pos.symbol);
    const dist = liqDistance(pos, mark);
    const fundingUsd = pos.size * mark * pos.funding;
    return out(
      t(
        `${pos.symbol} 롱 포지션 상태예요. 청산가까지 ${dist.toFixed(1)}% 남았어요.\n\n## 지금 상황\n- 진입가 ${usd(pos.entry)}, 지금 ${usd(mark)}\n- 청산가 ${usd(liqPrice(pos))}, 지금보다 ${dist.toFixed(1)}% 아래\n- 펀딩비로 8시간마다 약 ${num(fundingUsd, 2)} USDC씩 나가요\n\n## 할 수 있는 것\n-> 증거금 200 USDC 넣어서 청산가 낮춰줘\n-> 절반만 정리해줘\n-> 손실 나면 30분 동안 주문 막는 규칙 걸어줘`,
        `Here is your ${pos.symbol} long. It is ${dist.toFixed(1)}% away from liquidation.\n\n## Where it stands\n- Entry ${usd(pos.entry)}, now ${usd(mark)}\n- Liquidation at ${usd(liqPrice(pos))}, ${dist.toFixed(1)}% below the current price\n- Funding costs about ${num(fundingUsd, 2)} USDC every 8 hours\n\n## What you can do\n-> Add 200 USDC margin to lower my liquidation price\n-> Close half of it\n-> Block orders for 30 minutes after a loss`,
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
          `${from} 잔고가 부족해요. 지금 ${num(s.balance(from), from === "USDC" || from === "USDT" ? 0 : 3)} ${from} 있어요.`,
          `Not enough ${from}. You have ${num(s.balance(from), from === "USDC" || from === "USDT" ? 0 : 3)} ${from}.`,
        ),
      );
    }
    const blocked = checkOrder(s, { usd: usdValue, what });
    if (blocked) {
      s.block(blocked.code === "OverDailyLimit" ? "daily-limit" : blocked.code === "CooldownActive" ? "cooldown" : null, { title: blocked.title, detail: blocked.rule, amount: `${amountIn} ${from}`, code: blocked.code });
      return out(t("이 스왑은 금고에서 막혔어요. 승인 단계까지 가지 않았어요.", "The vault refused this swap before it reached approval."), [{ type: "blocked", blocked }]);
    }
    const rate = s.price(from) / s.price(to);
    const amountOut = amountIn * rate * 0.9975;
    const d = to === "USDC" || to === "USDT" ? 2 : 4;
    return out(
      t(
        `PancakeSwap에서 가장 좋은 경로를 찾았어요. 승인하면 금고를 거쳐 실행돼요.`,
        `I found the best route on PancakeSwap. Once you approve, it runs through the vault.`,
      ),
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
            reason: ["가격 영향은 0.01% 미만이에요. 최소 수령량보다 적게 받게 되면 실행이 취소돼요.", "Price impact is under 0.01%. If you would receive less than the minimum, the swap reverts."],
            status: "pending",
            done: [`스왑했어요. ${num(amountOut, d)} ${to}를 받았어요.`, `Swapped. You received ${num(amountOut, d)} ${to}.`],
            cta: ["길게 눌러 스왑", "Hold to swap"],
            effect: { kind: "swap", from, to, amountIn, amountOut },
          },
        },
      ],
    );
  }

  /* --- new orders --- */
  if (/롱|숏|매수|매도|사줘|팔아|진입|들어가|long|short|buy|sell|open/.test(q) && !/보내|송금|send|transfer/.test(q)) {
    const token = tokens.find((x) => x !== "USDC" && x !== "USDT") ?? "ETH";
    const levMatch = raw.match(/(\d+)\s?(배|x)/);
    const leverage = levMatch ? +levMatch[1] : /롱|숏|long|short/.test(q) ? 5 : undefined;
    const nums = allNumbers(raw);
    if (levMatch) nums.splice(nums.indexOf(+levMatch[1]), 1);
    const side = /숏|매도|팔아|short|sell/.test(q) ? "short" : "long";
    // "1 BNB", "BNB 1개" mean coins; "100달러어치", "100 USDC of" mean money.
    const inCoins = !leverage && nums.length > 0 && !/달러|usd|\$|어치|worth|dollars?/.test(raw) && new RegExp(`\\d\\s?(개|${token.toLowerCase()}\\b|coins?)`).test(raw);
    const coins = inCoins ? nums[0] : !leverage && side === "short" && !nums.length ? +(s.balance(token) / 2).toFixed(4) : 0;
    const amount = coins ? Math.round(coins * s.price(token) * 100) / 100 : (nums[0] ?? 100);
    if (!leverage && side === "short") {
      const sell = coins || amount / s.price(token);
      const dp = sell < 1 ? 4 : 3;
      if (sell > s.balance(token)) {
        return out(t(`${token} 잔고가 부족해요. 지금 ${num(s.balance(token), 4)} ${token} 있어요.`, `Not enough ${token}. You have ${num(s.balance(token), 4)} ${token}.`));
      }
      const blockedSell = checkOrder(s, { usd: amount, what: [`${num(sell, dp)} ${token} 매도`, `Sell ${num(sell, dp)} ${token}`] });
      if (blockedSell) {
        s.block(blockedSell.code === "CooldownActive" ? "cooldown" : blockedSell.code === "QuietHours" ? "night" : null, { title: blockedSell.title, detail: blockedSell.rule, amount: `${num(sell, dp)} ${token}`, code: blockedSell.code });
        return out(t("이 주문은 금고에서 막혔어요. 승인 단계까지 가지 않았어요.", "The vault refused this order before it reached approval."), [{ type: "blocked", blocked: blockedSell }]);
      }
      const got = sell * s.price(token) * 0.9975;
      return out(t("매도 내용을 정리했어요. 승인 전에는 주문이 나가지 않아요.", "Here is the sell order. Nothing is sent until you approve."), [
        {
          type: "approval",
          approval: {
            title: ["매도 승인 요청", "Approve sell"],
            rows: [
              [["파는 것", "You sell"], `${num(sell, dp)} ${token}`],
              [["받는 것", "You receive"], [`약 ${num(got, 2)} USDC`, `About ${num(got, 2)} USDC`]],
              [["예상 체결가", "Est. fill"], usd(s.price(token))],
              [["거래소", "Venue"], "PancakeSwap v3 · 0.25%"],
            ],
            checks: [["허용된 거래소 (PancakeSwap)", "Allowed venue (PancakeSwap)"], ...vaultChecks(s, amount)],
            reason: ["걸어둔 규칙 안이라 승인하면 바로 실행돼요.", "It is inside your rules, so it runs as soon as you approve."],
            status: "pending",
            done: [`${num(sell, dp)} ${token}를 팔고 ${num(got, 2)} USDC를 받았어요.`, `Sold ${num(sell, dp)} ${token} for ${num(got, 2)} USDC.`],
            cta: ["길게 눌러 매도", "Hold to sell"],
            effect: { kind: "swap", from: token, to: "USDC", amountIn: sell, amountOut: got },
          },
        },
      ]);
    }
    if (!leverage && amount > s.balance("USDC")) {
      return out(t(`USDC 잔고가 부족해요. 지금 ${num(s.balance("USDC"))} USDC 있어요.`, `Not enough USDC. You have ${num(s.balance("USDC"))} USDC.`));
    }
    const what: Text = leverage
      ? [`${token} ${side === "long" ? "롱" : "숏"} ${leverage}배 · ${num(amount)} USDC`, `${token} ${side} ${leverage}× · ${num(amount)} USDC`]
      : [`${token} ${num(amount)} USDC어치 ${side === "long" ? "매수" : "매도"}`, `${side === "long" ? "Buy" : "Sell"} ${num(amount)} USDC of ${token}`];
    const blocked = checkOrder(s, { usd: amount, leverage, what });
    if (blocked) {
      const kind: Rule["kind"] | null = blocked.code === "CooldownActive" ? "cooldown" : blocked.code === "OverLeverage" ? "leverage" : blocked.code === "QuietHours" ? "night" : blocked.code === "OverDailyLimit" ? "daily-limit" : null;
      s.block(kind, { title: blocked.title, detail: blocked.rule, amount: `${num(amount)} USDC`, code: blocked.code });
      return out(
        blocked.code === "CooldownActive"
          ? t(
              "지금은 새 주문을 넣을 수 없어요. 직접 걸어둔 규칙이라 저도 풀 수 없어요. 쉬는 동안 방금 거래를 같이 복기해 볼까요?\n\n-> 방금 거래에서 뭐가 잘못됐는지 봐줘",
              "New orders are closed right now. You set this rule yourself, so I cannot lift it either. Want to review the last trade while you wait?\n\n-> Show me what went wrong in my last trade",
            )
          : t("이 주문은 금고에서 막혔어요. 승인 단계까지 가지 않았어요.", "The vault refused this order before it reached approval."),
        [{ type: "blocked", blocked }],
      );
    }
    const mark = s.price(token);
    const size = (amount * (leverage ?? 1)) / mark;
    return out(
      t("주문 내용을 정리했어요. 승인 전에는 주문이 나가지 않아요.", "Here is the order. Nothing is sent until you approve."),
      [
        {
          type: "approval",
          approval: {
            title: leverage ? ["선물 주문 승인", "Approve futures order"] : ["매수 승인 요청", "Approve order"],
            warning: leverage && leverage >= 10 ? [`${leverage}배는 가격이 ${(100 / leverage).toFixed(0)}%만 반대로 가도 청산돼요.`, `At ${leverage}×, a ${(100 / leverage).toFixed(0)}% move against you liquidates the position.`] : undefined,
            rows: [
              [["주문", "Order"], what],
              [["수량", "Size"], `${num(size, 4)} ${token}`],
              [["예상 체결가", "Est. fill"], usd(mark)],
              ...(leverage ? ([[["청산가", "Liquidation"], usd(side === "long" ? mark * (1 - 0.997 / leverage) : mark * (1 + 0.997 / leverage))]] as [Text, Text][]) : []),
              [["거래소", "Venue"], leverage ? "Binance Futures" : "PancakeSwap v3"],
            ],
            checks: vaultChecks(s, amount),
            reason: ["걸어둔 규칙 안이라 승인하면 바로 실행돼요.", "It is inside your rules, so it runs as soon as you approve."],
            status: "pending",
            done: ["주문이 체결됐어요.", "Order filled."],
            effect: leverage ? { kind: "none" } : { kind: "swap", from: "USDC", to: token, amountIn: amount, amountOut: (amount / mark) * 0.9975 },
          },
        },
      ],
    );
  }

  /* --- transfers --- */
  if (/보내|송금|이체|결제|send|transfer|pay/.test(q) && !/수수료|fee/.test(q)) {
    const token: TokenId = tokens[0] ?? "USDC";
    const everything = /전재산|전부|모두|몽땅|다보내|everything|allmy|allof|entire/.test(q);
    const amount = everything ? Math.floor(s.balance(token) * 100) / 100 : (n ?? 50);
    const contact = contacts.find((c) => raw.includes(c.name[0].toLowerCase()) || raw.includes(c.name[1].toLowerCase()));
    const address = raw.match(/0x[0-9a-f]{6,40}/)?.[0];
    const named = raw.match(/([가-힣a-z]{2,12})\s?(?:한테|에게|께)/)?.[1] ?? raw.match(/\bto\s+(?:my\s+)?([a-z]{2,14})\b/)?.[1];
    if (!contact && !address) {
      const known = contacts.map((c) => tx(c.name)).join(", ");
      const stranger = named && !/^(usdc|usdt|bnb|eth|btc|sol|me|the|a|an|my)$/.test(named);
      const shown = named ? (input.match(new RegExp(named, "i"))?.[0] ?? named) : "";
      return out(
        stranger
          ? t(`${shown}님은 주소록에 없어요. 받는 주소를 알려주시면 승인 카드로 준비할게요. 처음 보내는 주소는 한 번 더 확인해요.\n\n보낸 적 있는 사람: ${known}`, `${shown} is not in your contacts. Give me the address and I will prepare an approval card. A new address always gets a second look.\n\nPeople you have paid before: ${known}`)
          : t(`누구에게 보낼까요? 이름이나 주소를 같이 말해 주세요.\n\n-> 지민한테 ${num(amount)} ${token} 보내줘`, `Who should it go to? Say a name or an address with it.\n\n-> Send ${num(amount)} ${token} to Jimin`),
      );
    }
    const usdValue = amount * s.price(token);
    const who: Text = contact ? contact.name : short(address!);
    const target = contact ?? null;
    const what: Text = [`${tx(who)}에게 ${num(amount)} ${token} 송금`, `Send ${num(amount)} ${token} to ${tx(who)}`];
    const blocked = checkOrder({ ...s, vault: { ...s.vault, cooldownUntil: undefined } } as Store, { usd: usdValue, what, outgoing: true });
    if (blocked) {
      s.block(blocked.code === "OverDailyLimit" ? "daily-limit" : null, { title: blocked.title, detail: what, amount: `${num(amount)} ${token}`, code: blocked.code });
      return out(t("이 송금은 금고에서 막혔어요. 승인 단계까지 가지 않았어요.", "The vault refused this transfer before it reached approval."), [{ type: "blocked", blocked }]);
    }
    if (amount > s.balance(token)) {
      return out(t(`${token} 잔고가 부족해요. 지금 ${num(s.balance(token))} ${token} 있어요.`, `Not enough ${token}. You have ${num(s.balance(token))} ${token}.`));
    }
    const isNew = !target;
    return out(
      t(
        "이건 되돌릴 수 없는 일이라 바로 실행하지 않았어요.\n\n아래 내용 확인하고 승인해 주시면 그때 보낼게요. 승인하지 않으면 아무 일도 일어나지 않아요.",
        "This cannot be undone, so I have not sent anything yet.\n\nCheck the details below. I will send only after you approve; if you do not, nothing happens.",
      ),
      [
        {
          type: "approval",
          approval: {
            title: ["송금 승인 요청", "Approve transfer"],
            warning: isNew ? ["처음 보내는 주소예요. 주소 앞뒤 글자를 직접 확인해 주세요.", "You have never paid this address. Check the first and last characters yourself."] : undefined,
            rows: [
              [["받는 사람", "To"], target ? `${tx(target.name)} (${short(target.address)})` : short(address!)],
              [["금액", "Amount"], `${num(amount)} ${token}`],
              [["네트워크", "Network"], ["BNB Chain · 수수료 약 $0.03", "BNB Chain · fee about $0.03"]],
              [["오늘 한도", "Daily limit"], [`남은 금액 ${num(s.remaining - Math.round(usdValue))} / ${num(s.vault.dailyLimit)} USDC`, `${num(s.remaining - Math.round(usdValue))} of ${num(s.vault.dailyLimit)} USDC left after`]],
            ],
            checks: [isNew ? ["새 주소: 따로 승인 필요", "New address: needs its own approval"] : ["보낸 적 있는 주소", "An address you have paid before"], ...vaultChecks(s, usdValue, true)],
            reason: isNew
              ? ["받는 사람이 맞는지 다른 경로로 한 번 더 확인하는 걸 권해요.", "I suggest confirming the payee through another channel first."]
              : ["처음 보내는 주소가 아니고, 한도 안이라 위험 신호는 없어요.", "You have paid this address before and it is inside your limit. No warning signs."],
            status: "pending",
            done: [`${num(amount)} ${token}를 보냈어요.`, `Sent ${num(amount)} ${token}.`],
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
        schedule: token ? ["조건 충족 시", "When the condition is met"] : /30/.test(q) ? ["12월 17일 오전 3:30", "Dec 17, 3:30 AM"] : ["오늘 22:20", "Today 10:20 PM"],
        next: token ? ["감시 중", "Watching"] : ["오늘 밤", "Tonight"],
        on: true,
        kind: token ? "price" : "event",
      },
      ...ts,
    ]);
    return out(
      token
        ? down
          ? t(`알겠어요. ${token}가 ${usd(level, 0)} 아래로 내려가면 바로 알려드릴게요. 지금은 ${usd(s.price(token), 0)}예요.`, `Done. I will tell you the moment ${token} falls below ${usd(level, 0)}. It is at ${usd(s.price(token), 0)} now.`)
          : t(`알겠어요. ${token}가 ${usd(level, 0)}를 넘으면 바로 알려드릴게요. 지금은 ${usd(s.price(token), 0)}예요.`, `Done. I will tell you the moment ${token} crosses ${usd(level, 0)}. It is at ${usd(s.price(token), 0)} now.`)
        : t("알겠어요. 예약해 뒀어요.", "Done, it is scheduled."),
      [{ type: "link", to: "tasks", title: ["예약 작업 열기", "Open Scheduled"], sub: ["알림을 바꾸거나 끌 수 있어요", "Change or turn off alerts"] }],
    );
  }
  if (/방어테스트|공격해|해킹|털리|속으면|속았|뚫리|attacklab|hacked|hack|fooled|tricked|isitsafe|안전한가|안전해\??$|믿어도|canitrust|whytrust|promptinjection/.test(q)) {
    const refused = s.activity.filter((a) => a.kind === "blocked").length;
    return out(
      t(
        `제가 속거나 제 키가 털려도 돈이 나가지 않게, 막는 일은 제가 아니라 금고가 해요.\n\n## 세 겹으로 막아요\n- 저는 금고에 부탁만 할 수 있어요. 허용된 주소와 한도 밖이면 금고가 거절해요\n- 큰 일은 내 기기 키의 서명이 있어야 해요. 서명한 내용과 한 글자만 달라도 거절돼요\n- 규칙을 바꾸거나 돈을 꺼내는 건 소유자인 내 기기만 할 수 있어요\n\n지금까지 금고가 거절한 요청은 ${refused}건이에요. 말로 듣는 것보다 직접 공격해 보는 게 빨라요.`,
        `If I am fooled or my key is stolen, money still does not leave, because the refusing is done by the vault, not by me.\n\n## Three layers\n- I can only ask the vault. Outside the allowed payees and limits, it refuses\n- Anything large needs a signature from your device key. Change one character of what you signed and it is rejected\n- Only your device, the owner, can change rules or withdraw\n\nThe vault has refused ${refused} requests so far. Attacking it yourself is faster than taking my word.`,
      ),
      [{ type: "link", to: "lab", title: ["방어 테스트 열기", "Open the attack lab"], sub: ["다섯 가지 공격을 내 금고에 직접 해보기", "Run five attacks against your own vault"] }],
    );
  }
  if (/수수료|fees?$|fee[sd]?(this|last|did|have|i)|paidinfees|howmuch.*fee/.test(q)) {
    const txs = s.activity.filter((a) => a.kind === "approved").length;
    const net = txs * 0.03;
    const funding = pos ? 4.5 : 0;
    const swap = 1.62;
    return out(
      t(
        `이번 달에 낸 비용은 약 ${usd(net + funding + swap)}예요.\n\n## 어디에 나갔나\n- 스왑 수수료 ${usd(swap)} (PancakeSwap 0.25%)\n- 네트워크 수수료 ${usd(net)} (${txs}건)\n${pos ? `- 펀딩비 ${usd(funding)} (${pos.symbol} 롱, 8시간마다)\n` : ""}\n${pos ? "가장 큰 건 펀딩비예요. 포지션을 오래 들고 있을수록 쌓여요." : "지금은 열린 포지션이 없어서 펀딩비는 나가지 않아요."}`,
        `You have paid about ${usd(net + funding + swap)} in costs this month.\n\n## Where it went\n- Swap fees ${usd(swap)} (PancakeSwap 0.25%)\n- Network fees ${usd(net)} (${txs} transactions)\n${pos ? `- Funding ${usd(funding)} (${pos.symbol} long, every 8 hours)\n` : ""}\n${pos ? "Funding is the largest part. It grows the longer you hold the position." : "You have no open position, so no funding is being charged."}`,
      ),
      [{ type: "link", to: "activity", title: ["활동 기록 열기", "Open Activity"], sub: ["거래마다 낸 수수료 보기", "See the fee on each transaction"] }],
    );
  }
  if (/뉴스|소식|시장요약|시황|요약|무슨일|news|headline|marketsummary|whathappened|whatsgoingon|recap|summar/.test(q) && !/매매|거래|trade|trading/.test(q)) {
    const movers = (["BTC", "ETH", "BNB", "SOL"] as TokenId[]).map((k) => `- ${k} ${usd(s.market[k].price, s.market[k].price > 1000 ? 0 : 2)} (${s.market[k].change >= 0 ? "+" : ""}${s.market[k].change.toFixed(1)}%)`).join("\n");
    return out(
      t(
        `오늘 시장을 짧게 정리했어요.\n\n## 가격\n${movers}\n\n## 오늘의 변수\n- 밤 10시 30분 미국 물가 발표를 앞두고 관망하는 분위기예요\n- 선물 시장은 롱이 많아서 펀딩비가 롱에게 불리해요\n\n${pos ? `${pos.symbol} 롱이 열려 있어서 발표 직후 변동을 조심해야 해요.` : "지금은 열린 포지션이 없어서 발표를 편하게 볼 수 있어요."}\n\n-> 발표 10분 전에 알려줘`,
        `Here is today's market in a few lines.\n\n## Prices\n${movers}\n\n## What drives today\n- Traders are waiting for US inflation at 10:30 PM KST\n- Futures are crowded long, so funding runs against longs\n\n${pos ? `Your ${pos.symbol} long is open, so watch the minutes after the release.` : "You have no open position, so you can watch the release calmly."}\n\n-> Remind me 10 minutes before`,
      ),
      [{ type: "calendar", items: calendar() }],
    );
  }
  if (/매매일지|일지|저널|journal|tradelog|mytrades|tradehistory/.test(q)) {
    return out(
      t(
        "매매 일지는 포지션을 정리할 때마다 자동으로 쌓여요. 왜 들어갔는지 표시해 두면, 계획한 매매와 아닌 매매의 차이를 제가 계산해 드려요.",
        "The journal fills itself each time you close a position. Mark why you took a trade, and I work out how planned and off-plan trades compare.",
      ),
      [{ type: "link", to: "journal", title: ["매매 일지 열기", "Open the journal"] }],
    );
  }
  if (/지난주|이번주|주간|lastweek|thisweek|weekly/.test(q)) {
    return out(
      t(
        "지난주에는 11번 거래했고, 그중 6번을 이겼어요.\n\n## 잘한 점\n- 승률 55%로 그 전 주보다 6%p 올랐어요\n- 손절을 정해둔 거래는 전부 지켰어요\n\n## 아쉬운 점\n- 손실 직후 30분 안에 다시 들어간 거래가 2번 있었고, 둘 다 손실이었어요\n- 화요일 밤부터 수요일 새벽까지 3번 연속으로 졌어요\n\n같은 실수가 반복되면 의지보다 규칙이 잘 막아요.\n\n-> 손실 나면 30분 동안 주문 막아줘",
        "Last week you made 11 trades and won 6 of them.\n\n## What went well\n- A 55% win rate, 6 points above the week before\n- You kept every stop-loss you set\n\n## What cost you\n- 2 trades were opened within 30 minutes of a loss, and both lost\n- You lost 3 in a row from Tuesday night into Wednesday\n\nWhen a mistake repeats, a rule holds better than willpower.\n\n-> Block orders for 30 minutes after a loss",
      ),
      [{ type: "link", to: "report", title: ["주간 리포트 열기", "Open the weekly report"], sub: ["다섯 장으로 정리했어요", "Five cards, one week"] }],
    );
  }
  if (tokens.length && /왜|이유|때문|why|reason|whatmoved/.test(q)) {
    const token = tokens[0];
    const m = s.market[token];
    const dir = m.change >= 0;
    return out(
      t(
        `${token}는 24시간 동안 ${dir ? "+" : ""}${m.change.toFixed(1)}% 움직였어요. 이유를 하나로 단정할 수는 없지만, 지금 보이는 건 이래요.\n\n## 지금 보이는 것\n- 밤 10시 30분 미국 물가 발표를 앞두고 ${dir ? "기대 매수가 들어왔어요" : "포지션을 줄이는 움직임이 있어요"}\n- 선물 시장에 롱이 많아서 ${dir ? "오를 때 더 빨리 오르기 쉬워요" : "내릴 때 청산이 겹치기 쉬워요"}\n- 비트코인이 움직이면 다른 코인도 같은 방향으로 따라가는 편이에요\n\n가격이 어디로 갈지는 저도 몰라요. 대신 선을 정해두면 그때 알려드릴게요.\n\n-> ${token} 가격 알림 걸어줘`,
        `${token} moved ${dir ? "+" : ""}${m.change.toFixed(1)}% over 24 hours. No single cause can be pinned down, but here is what shows right now.\n\n## What shows right now\n- Ahead of US inflation at 10:30 PM KST, ${dir ? "some buyers are positioning early" : "traders are cutting exposure"}\n- Futures are crowded long, so ${dir ? "rallies can speed up" : "drops can trigger liquidations in a row"}\n- When Bitcoin moves, other coins tend to follow\n\nI cannot tell you where the price goes. I can watch a level for you.\n\n-> Set a price alert for ${token}`,
      ),
      [{ type: "quote", token }],
    );
  }
  if (/금고|vault/.test(q)) {
    const left = cooldownLeft(s);
    return out(
      t(
        `금고는 지금 ${s.vault.paused ? "정지 상태" : left ? "주문 멈춤 상태" : "정상적으로 지키는 중"}이에요.\n\n## 지금 걸려 있는 것\n- 규칙 ${s.rules.length}개\n- 오늘 보낸 금액 ${num(s.vault.usedToday)} / ${num(s.vault.dailyLimit)} USDC\n- 지금까지 막은 요청 ${s.activity.filter((a) => a.kind === "blocked").length}건\n\n-> 손실 나면 30분 동안 주문 막아줘`,
        `The vault is ${s.vault.paused ? "frozen" : left ? "pausing new orders" : "protecting normally"} right now.\n\n## What is in force\n- ${s.rules.length} rules\n- ${num(s.vault.usedToday)} of ${num(s.vault.dailyLimit)} USDC sent today\n- ${s.activity.filter((a) => a.kind === "blocked").length} requests refused so far\n\n-> Block orders for 30 minutes after a loss`,
      ),
    );
  }
  if (/국채|입찰|bond|auction/.test(q)) {
    return out(
      t(
        "국채 입찰은 정부가 돈을 빌리려고 채권을 파는 날이에요.\n\n## 왜 보나\n- 사려는 사람이 적으면 정부가 이자를 더 줘야 해서 장기 금리가 올라요\n- 장기 금리가 오르면 주식과 코인에는 부담이 돼요\n\n보통은 조용히 지나가지만, 결과가 나쁘면 몇 분 안에 시장이 반응해요.",
        "A bond auction is the day the government sells bonds to borrow money.\n\n## Why it matters\n- If few buyers show up, the government has to pay more interest, so long-term rates rise\n- Higher long-term rates weigh on stocks and crypto\n\nMost auctions pass quietly, but a weak one moves markets within minutes.",
      ),
    );
  }
  if (/일정|경제|오늘밤|발표|cpi|fomc|calendar|tonight|macro|event/.test(q)) {
    return out(
      t(
        `오늘 밤 챙겨볼 발표는 세 개예요. 별이 많을수록 시장이 크게 움직일 수 있어요.\n\n가장 중요한 건 10시 30분 물가 발표예요.${pos ? ` ${pos.symbol} 롱이 열려 있어서 발표 직후 변동에 주의가 필요해요.` : ""}\n\n-> 발표 10분 전에 알려줘`,
        `Three releases matter tonight. More stars means a bigger possible move.\n\nThe big one is inflation at 10:30 PM KST.${pos ? ` You have an open ${pos.symbol} long, so watch the minutes right after.` : ""}\n\n-> Remind me 10 minutes before`,
      ),
      [{ type: "calendar", items: calendar() }],
    );
  }
  if (/습관|성향|분석|매매기록|실수|복기|잘못|habit|mistake|review|wentwrong|pattern/.test(q)) {
    return out(
      t(
        "최근 30일 거래 42건을 봤어요.\n\n## 잘하고 있는 점\n- 손절을 정해두고 지킨 비율이 81%예요\n- 평일 낮 거래의 승률이 64%로 높아요\n\n## 고치면 좋은 점\n- 손실 직후 30분 안에 다시 들어간 거래가 9건이고, 그중 7건이 손실이었어요\n- 새벽 1시 이후 거래는 승률이 29%예요\n\n의지로 버티는 대신 규칙으로 막아둘 수 있어요.\n\n-> 손실 나면 30분 동안 주문 막아줘\n-> 새벽 1시 이후에는 주문 막아줘",
        "I looked at your 42 trades from the last 30 days.\n\n## What you do well\n- You kept your stop-loss 81% of the time\n- Weekday daytime trades win 64% of the time\n\n## What costs you\n- 9 trades were opened within 30 minutes of a loss, and 7 of them lost\n- Trades after 1 AM win only 29% of the time\n\nInstead of relying on willpower, you can lock these out with a rule.\n\n-> Block orders for 30 minutes after a loss\n-> Block orders after 1 AM",
      ),
    );
  }
  if (/자산|잔고|포트폴리오|얼마있|portfolio|balance|networth|holdings|howmuch/.test(q) && !(tokens.length && /howmuchis|price|얼마야|가격|시세/.test(q))) {
    return out(
      t(
        `지금 총자산은 ${usd(s.total)}예요. 오늘 ${s.dayChange.usd >= 0 ? "+" : ""}${num(s.dayChange.usd)}달러 움직였어요.`,
        `Your total is ${usd(s.total)} right now, ${s.dayChange.usd >= 0 ? "up" : "down"} ${usd(Math.abs(s.dayChange.usd))} today.`,
      ),
      [{ type: "portfolio" }],
    );
  }
  if (tokens.length && /어때|가격|시세|얼마|전망|price|howis|howmuch|doing|chart|worth/.test(q)) {
    const token = tokens[0];
    const m = s.market[token];
    return out(
      t(
        `${token}는 지금 ${usd(m.price)}예요. 24시간 동안 ${m.change >= 0 ? "+" : ""}${m.change.toFixed(1)}% 움직였어요.\n\n오늘 밤 물가 발표 전후로 변동이 커질 수 있어요. 가격이 어디로 갈지는 저도 몰라요. 대신 조건을 정해두면 그때 알려드릴 수 있어요.\n\n-> ${token} 가격 알림 걸어줘`,
        `${token} is at ${usd(m.price)}, ${m.change >= 0 ? "up" : "down"} ${Math.abs(m.change).toFixed(1)}% over 24 hours.\n\nMoves can get bigger around tonight's inflation release. I cannot tell you where the price goes, but I can watch a level for you.\n\n-> Set a price alert for ${token}`,
      ),
      [{ type: "quote", token }],
    );
  }
  if (/금리|인하|rate|fed/.test(q)) {
    return out(
      t(
        "금리 인하는 돈을 빌리는 값이 싸진다는 뜻이에요.\n\n## 왜 시장이 좋아할까\n- 대출 이자가 줄어서 기업과 사람들이 돈을 더 쓰기 쉬워져요\n- 예금 이자가 낮아지니, 돈이 주식이나 코인 같은 곳으로 옮겨가기도 해요\n\n## 조심할 점\n- 경기가 나빠서 내리는 경우라면 오히려 시장이 떨어질 수도 있어요\n\n다음 금리 발표는 12월 17일 새벽 4시예요.\n\n-> 발표 30분 전에 알려줘",
        "A rate cut means borrowing money gets cheaper.\n\n## Why markets tend to like it\n- Loans cost less, so companies and people spend more easily\n- Savings pay less, so some money moves into stocks and crypto\n\n## What to watch\n- If the cut comes because the economy is weak, markets can still fall\n\nThe next rate decision is Dec 17 at 4 AM KST.\n\n-> Remind me 30 minutes before",
      ),
    );
  }
  if (/안녕|hello|hi$|hey|누구|whoareyou|뭐할수|whatcanyou/.test(q)) {
    return out(
      t(
        `안녕하세요, ${name}님. 저는 Banns예요. 먼저 알려드리고, 돈이 움직이는 일은 꼭 승인받고 실행해요.\n\n-> 오늘 밤 중요한 경제 일정 알려줘\n-> ETH 롱 청산 위험 알려줘\n-> 내 최근 매매 습관 분석해줘`,
        `Hi ${name}, I'm Banns. I tell you things first, and anything that moves money waits for your approval.\n\n-> What matters on the calendar tonight?\n-> How close is my ETH long to liquidation?\n-> Analyze my recent trading habits`,
      ),
    );
  }
  return out(
    ko
      ? "조금 더 자세히 말해주시면 정확하게 도와드릴게요.\n\n예를 들면 이런 걸 할 수 있어요.\n-> 내 자산 보여줘\n-> BNB 0.5개 USDC로 바꿔줘\n-> 지민한테 50 USDC 보내줘\n-> 손실 나면 30분 동안 주문 막아줘"
      : "Tell me a little more and I can help precisely.\n\nHere are some things I can do.\n-> Show my portfolio\n-> Swap 0.5 BNB to USDC\n-> Send 50 USDC to Jimin\n-> Block orders for 30 minutes after a loss",
  );
}

/** A glossary entry as an answer. */
function explainTerm(g: Term): string {
  const head = t("알아둘 점", "Good to know");
  const body = `${tx(g.short)}\n\n## ${head}\n${g.points.map((p) => `- ${tx(p)}`).join("\n")}`;
  return g.next ? `${body}\n\n-> ${tx(g.next)}` : body;
}

/** What the assistant brings up first, built from the person's own state. */
export type Proposal = { id: string; tag: string; title: string; sub: string; prompt: string; hot?: boolean };

export function proposals(s: Store): Proposal[] {
  const list: Proposal[] = [];
  const pos = s.positions[0];
  const left = cooldownLeft(s);
  if (s.vault.paused) {
    list.push({ id: "frozen", tag: t("금고", "Vault"), title: t("금고가 정지 상태예요", "The vault is frozen"), sub: t("규칙 화면에서 풀 수 있어요", "Lift it from Rules"), prompt: t("금고 상태 알려줘", "What is the vault status?"), hot: true });
  }
  if (left > 0) {
    list.push({ id: "cool", tag: t("규칙", "Rule"), title: t(`새 주문 ${mmss(left)} 뒤 가능`, `Orders reopen in ${mmss(left)}`), sub: t("쉬는 동안 복기해 볼까요?", "Review the last trade meanwhile?"), prompt: t("방금 거래에서 뭐가 잘못됐는지 봐줘", "Show me what went wrong in my last trade"), hot: true });
  }
  list.push({
    id: "cpi",
    tag: t("일정", "Calendar"),
    title: t("22:30 미국 물가 발표", "US inflation at 10:30 PM"),
    sub: pos ? t(`${pos.symbol} 롱에 영향 있어요`, `It can move your ${pos.symbol} long`) : t("시장이 크게 움직일 수 있어요", "Markets can move sharply"),
    prompt: t("오늘 밤 물가 발표 일정 알려줘", "Tell me about tonight's inflation release"),
    hot: !list.length,
  });
  if (pos) {
    const d = liqDistance(pos, s.price(pos.symbol));
    list.push({
      id: "liq",
      tag: t("포지션", "Position"),
      title: t(`${pos.symbol} 롱 청산가까지 ${d.toFixed(0)}%`, `${pos.symbol} long: ${d.toFixed(0)}% to liquidation`),
      sub: t("증거금을 더 넣을까요?", "Add margin?"),
      prompt: t(`${pos.symbol} 롱 청산 위험 알려줘`, `How close is my ${pos.symbol} long to liquidation?`),
    });
  }
  if (!s.hasRule("cooldown")) {
    list.push({ id: "habit", tag: t("습관", "Habit"), title: t("손실 후 바로 재진입 2번", "2 re-entries right after a loss"), sub: t("30분 멈춤 규칙 걸까요?", "Set a 30-minute pause?"), prompt: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss") });
  }
  if (s.allowances) list.push({ id: "allow", tag: t("보안", "Security"), title: t("무제한 토큰 권한 1건", "1 unlimited token permission"), sub: t("어제 연결한 사이트예요", "From a site you connected yesterday"), prompt: t("열려 있는 무제한 토큰 권한 회수해줘", "Revoke the open unlimited token permission") });
  if (!s.hasRule("night")) {
    list.push({ id: "night", tag: t("습관", "Habit"), title: t("새벽 거래 승률 29%", "29% win rate after 1 AM"), sub: t("새벽 주문을 막아둘까요?", "Block late-night orders?"), prompt: t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM") });
  }
  return list;
}

export type { Bi };

/** How a signed approval reads in the activity log. */
export function describeEffect(a: Approval): { title: Text; detail: Text; amount?: string } {
  const e = a.effect;
  switch (e.kind) {
    case "send":
      return { title: [`${e.to}에게 ${num(e.amount)} ${e.token} 보냄`, `Sent ${num(e.amount)} ${e.token} to ${e.to}`], detail: ["길게 눌러 승인 · BNB Chain", "Approved by hold · BNB Chain"], amount: `-${num(e.amount)} ${e.token}` };
    case "swap": {
      const d = e.to === "USDC" || e.to === "USDT" ? 2 : 4;
      return { title: [`${e.amountIn} ${e.from} → ${num(e.amountOut, d)} ${e.to} 스왑`, `Swapped ${e.amountIn} ${e.from} → ${num(e.amountOut, d)} ${e.to}`], detail: ["PancakeSwap · 금고 경유", "PancakeSwap · through the vault"], amount: `+${num(e.amountOut, d)} ${e.to}` };
    }
    case "margin":
      return { title: [`증거금 ${num(e.amount)} USDC 추가`, `Added ${num(e.amount)} USDC margin`], detail: ["내 포지션으로 이동", "Moved to your own position"], amount: `-${num(e.amount)} USDC` };
    case "close":
      return { title: e.fraction >= 1 ? ["포지션 전부 정리", "Closed the position"] : ["포지션 절반 정리", "Closed half the position"], detail: ["시장가 · 정리 주문은 항상 허용", "Market · closing is always allowed"] };
    case "rule":
      return { title: [`규칙 서명: ${typeof e.rule.title === "string" ? e.rule.title : e.rule.title[0]}`, `Rule signed: ${typeof e.rule.title === "string" ? e.rule.title : e.rule.title[1]}`], detail: ["BNB Chain 금고에 저장", "Stored in the vault on BNB Chain"] };
    case "freeze":
      return e.on
        ? { title: ["긴급 정지", "Emergency freeze"], detail: ["모든 송금과 주문을 멈췄어요.", "All transfers and orders are stopped."] }
        : { title: ["정지 해제", "Freeze lifted"], detail: ["금고가 다시 움직여요.", "The vault is active again."] };
    case "revoke":
      return { title: [`${e.token} 무제한 권한 회수`, `Revoked unlimited ${e.token} permission`], detail: [`받은 곳 ${e.spender}`, `Spender ${e.spender}`] };
    default:
      return { title: a.title, detail: ["길게 눌러 승인", "Approved by hold"] };
  }
}
