import { watchPrompt } from "@banns/watch/voice";
import { getLang, mmss, num, t, type Bi, type Text } from "./i18n";
import { liqDistance, type Approval, type Msg } from "./model";
import { cooldownLeft, type Store } from "./store";
import { converse, sessionToken } from "./server";
import { described } from "./wallet-aster";
import { journalHabits, localBrain } from "./demo";

export { journalHabits, parseRule, ruleTemplates, type RuleDraft } from "./demo";

/* ------------------------------------------------------------------ *
 * The one place the app talks to a backend.                           *
 *                                                                     *
 * Signed in to an assistant server: chat goes to the server's real    *
 * assistant. Otherwise (the public demo) the local demo brain in      *
 * demo.ts answers from mock state. VITE_BANNS_API_URL can point the   *
 * demo at another backend returning the same Reply shape.             *
 * ------------------------------------------------------------------ */

export type Reply = Omit<Msg, "id" | "role">;
export type AskContext = { signal?: AbortSignal; onText?: (text: string) => void; store: Store; expert: boolean; name: string; thread?: string; private?: boolean; useServer?: boolean; history?: Msg[]; principles?: string[] };

const API_URL = (import.meta.env.VITE_BANNS_API_URL as string | undefined)?.replace(/\/$/, "");

export async function ask(input: string, ctx: AskContext): Promise<Reply> {
  // Waiting to see how a thesis plays out is not a request to arm an alarm.
  const watch = /청산|깨워|감시|알림|전화|liquidation|wake me|alert|watch my|night watch/i.test(input)
    ? watchPrompt(input) : null;
  if (watch) {
    const rule = watch.kind === "draft" ? watch.rule : undefined;
    const text = watch.kind === "readOnly"
      ? t("야간 감시에서는 계좌를 읽고 알림만 보내요. 주문은 할 수 없어요.", "Night watch can read a position and alert you. It cannot place orders.")
      : watch.kind === "manage"
        ? t("여기서 감시 상태를 확인하거나 직접 종료할 수 있어요.", "Open your watch to check its status or stop it.")
        : rule
          ? t("BTC 청산가까지의 거리로 규칙을 준비했어요. 시간과 기준을 확인한 뒤 켜 주세요.", "I drafted a BTC alert. Check the time and limit before switching it on.")
          : t("BTC 청산가까지 몇 %가 남으면 깨울까요? ‘아침 7시까지 3% 남으면 깨워줘’처럼 말해 주세요.", "How close to BTC liquidation should I wake you? Try “Wake me at 3% until 7 am.”");
    return { text, cards: [{ type: "watch", rule }] };
  }
  // On an assistant server, signed up: the real assistant answers, with the user's own data and vault.
  if (ctx.private) return localBrain(input, ctx);
  if (ctx.useServer !== false && sessionToken()) {
    try {
      const r = await converse({ text: input, thread: ctx.thread, wallet: described() }, ctx.onText ?? (() => {}), ctx.signal);
      return { text: r.text, actions: r.actions?.map(a => a.tool + " · " + a.state), offer: r.offer, cards: r.charts?.map(c => ({ type: "chart" as const, ...c })) };
    } catch (e) {
      const code = (e as Error).message;
      if (ctx.signal?.aborted || !["rate", "chat"].includes(code)) throw e;
      return {
        text:
          code === "rate"
            ? t("잠시 뒤 다시 물어봐 주세요.", "Please ask again in a little while.")
            : t("대화 서버가 아직 준비되지 않았어요.", "The assistant is not ready on this server yet."),
      };
    }
  }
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


/** What the assistant brings up first, built from the person's own state. */
export type Proposal = { id: string; title: string; prompt: string; hot?: boolean };

export function proposals(s: Store): Proposal[] {
  const list: Proposal[] = [];
  const pos = s.positions[0];
  const left = cooldownLeft(s);
  if (s.vault.paused) {
    list.push({ id: "frozen", title: t("금고 정지됨", "Vault frozen"), prompt: t("금고 상태 알려줘", "What is the vault status?"), hot: true });
  }
  if (left > 0) {
    list.push({ id: "cool", title: t(`새 주문 ${mmss(left)} 뒤 가능`, `Orders reopen in ${mmss(left)}`), prompt: t("방금 거래에서 뭐가 잘못됐는지 봐줘", "Show me what went wrong in my last trade"), hot: true });
  }
  list.push({
    id: "cpi",
    title: t("22:30 미국 물가 발표", "US inflation at 10:30 PM"),
    prompt: t("오늘 밤 물가 발표 일정 알려줘", "Tell me about tonight's inflation release"),
    hot: !list.length,
  });
  if (pos) {
    const d = liqDistance(pos, s.price(pos.symbol));
    list.push({
      id: "liq",
      title: t(`${pos.symbol} 롱 청산가까지 ${d.toFixed(0)}%`, `${pos.symbol} long: ${d.toFixed(0)}% to liquidation`),
      prompt: t(`${pos.symbol} 롱 청산 위험 알려줘`, `How close is my ${pos.symbol} long to liquidation?`),
    });
  }
  const found = journalHabits().habits;
  const revenge = found.find((h) => h.id === "revenge");
  if (revenge && !s.hasRule("cooldown")) {
    const n = revenge.evidence.entries;
    list.push({ id: "habit", title: t(`손실 직후 재진입 ${n}번`, `${n} revenge entries`), prompt: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss") });
  }
  const night = found.find((h) => h.id === "late_night");
  if (night && !s.hasRule("night")) {
    const r = night.evidence.winRatePct;
    list.push({ id: "night", title: t(`새벽 거래 승률 ${r}%`, `${r}% win rate before 6 AM`), prompt: t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM") });
  }
  return list;
}

export type { Bi };

/** How a signed approval reads in the activity log. */
export function describeEffect(a: Approval): { title: Text; amount?: string } {
  const e = a.effect;
  switch (e.kind) {
    case "send":
      return { title: [`${e.to}에게 ${num(e.amount)} ${e.token} 보냄`, `Sent ${num(e.amount)} ${e.token} to ${e.to}`], amount: `-${num(e.amount)} ${e.token}` };
    case "swap": {
      const d = e.to === "USDC" || e.to === "USDT" ? 2 : 4;
      return { title: [`${e.amountIn} ${e.from} → ${num(e.amountOut, d)} ${e.to} 스왑`, `Swapped ${e.amountIn} ${e.from} → ${num(e.amountOut, d)} ${e.to}`], amount: `+${num(e.amountOut, d)} ${e.to}` };
    }
    case "margin":
      return { title: [`증거금 ${num(e.amount)} USDC 추가`, `Added ${num(e.amount)} USDC margin`], amount: `-${num(e.amount)} USDC` };
    case "close":
      return { title: e.fraction >= 1 ? ["포지션 전부 정리", "Closed the position"] : ["포지션 절반 정리", "Closed half the position"] };
    case "rule":
      return { title: [`규칙 서명: ${typeof e.rule.title === "string" ? e.rule.title : e.rule.title[0]}`, `Rule signed: ${typeof e.rule.title === "string" ? e.rule.title : e.rule.title[1]}`] };
    case "freeze":
      return e.on
        ? { title: ["긴급 정지", "Emergency freeze"] }
        : { title: ["정지 해제", "Freeze lifted"] };
    case "revoke":
      return { title: [`${e.token} 무제한 권한 회수`, `Revoked unlimited ${e.token} permission`] };
    default:
      return { title: a.title };
  }
}
