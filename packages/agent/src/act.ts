import { fill, next, orderAsk, type Draft, type Slot } from "./order";

/**
 * What the user's own sentence does, in a call as in typing: lay out an order, send it, close a position,
 * rest, or drop it. Fixed rules, never the model, so the app can act at once and Banns can say exactly what
 * happened. The app and the server run the same rules over the same sentences and so agree.
 */
export type Whole = { coin: string; side: "long" | "short"; usd: number; stop: number; leverage: number };
export type Act =
  | { do: "ask"; slot: Slot; draft: Draft }
  | { do: "lay"; order: Whole; words: string }
  /** `anyway`: said after Banns stepped in front of it. */
  | { do: "send"; order: Whole; words: string; anyway: boolean }
  | { do: "close"; coin?: string }
  | { do: "rest" }
  | { do: "drop" };
/** What a conversation remembers between sentences. */
export type Following = {
  asking?: { draft: Draft; slot: Slot; words: string };
  laid?: { order: Whole; words: string };
  /** The order last sent for: "anyway" refers to it. */
  tried?: { order: Whole; words: string };
};
export type Ground = { coins: readonly string[]; maxLeverage: number; coin?: string; leverage?: number };

const COIN = /비트\s?코인|비트|이더리움|이더|솔라나|솔|비앤비|\b(?:btc|eth|sol|bnb)\b/gi;
const NAMES: [RegExp, string][] = [
  [/비트|btc/i, "BTC"],
  [/이더|eth/i, "ETH"],
  [/솔|sol/i, "SOL"],
  [/비앤비|bnb/i, "BNB"],
];
/** Words that carry no meaning of their own in a short command. */
const FILLER =
  /^(?:응|어|네|예|그래|그럼|오케이|ok(?:ay)?|좋아|알았어|알겠어|yes|yeah|yep|sure|please|just)\s+|\s+(?:줘|주세요|줄래|해\s?줘|please|now)$/gi;
const tidy = (text: string) => {
  let t = text
    .toLowerCase()
    .replace(/[.,!~…"'“”‘’]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (let was = ""; was !== t; ) {
    was = t;
    t = t.replace(FILLER, " ").trim();
  }
  return t;
};
// Each is the whole sentence, not a part of one: "생각 정리해 줘" closes nothing.
const SEND =
  /^(?:그래도\s*)?(?:그대로|이대로|바로|그냥|지금)?\s*(?:넣어|넣자|넣을게|넣어라|보내|보내자|진행해|진행하자|주문해|들어가|들어가자|가자|고|send(?: it)?|go(?: ahead)?|do it|place it|put it in)$/;
const ANYWAY = /그래도|상관\s?없|anyway|still/;
const CLOSE =
  /^(?:이제|지금|그냥|바로)?\s*(?:포지션|position)?\s*(?:전부|다|모두|all)?\s*(?:정리해|정리하자|정리할게|정리|청산해|청산하자|청산할게|청산|닫아|닫자|닫을게|빼|빼자|뺄게|close(?: it| out| the position| my position)?|get me out|exit)$/;
const REST =
  /^(?:(?:10|십)\s?분|잠깐|좀|조금)?\s*(?:만\s*)?(?:쉴게|쉬자|쉴래|쉬어|쉬고\s?올게|쉬었다\s?올게|쉬었다\s?갈게|take a break|i ?(?:will|'ll) rest|let me rest|rest)$/;
const DROP =
  /^(?:취소|취소해|됐어|아니야|아니|안\s?할래|하지\s?말자|말자|접자|접을게|cancel(?: it)?|never ?mind|no|forget it)$/;

/** One sentence further: what the conversation now remembers, and what this sentence does (if anything). */
export function step(was: Following, text: string, g: Ground): { now: Following; act?: Act } {
  const said = text.trim();
  if (!said) return { now: was };
  const { asking, ...kept } = was;
  const draft = (asking && fill(asking.draft, said, asking.slot)) ?? orderAsk(said);
  if (draft) {
    draft.coin ??= g.coin;
    const words = (asking?.words ?? said).slice(0, 120);
    const slot = next(draft);
    if (slot) return { now: { ...kept, asking: { draft, slot, words } }, act: { do: "ask", slot, draft } };
    if (!g.coins.includes(draft.coin!)) return { now: kept };
    const order: Whole = {
      coin: draft.coin!,
      side: draft.side!,
      usd: draft.usd!,
      stop: draft.stop!,
      leverage: Math.max(1, Math.min(g.maxLeverage, Math.round(draft.leverage ?? g.leverage ?? 1))),
    };
    return { now: { ...kept, laid: { order, words } }, act: { do: "lay", order, words } };
  }
  if (said.length > 40) return { now: kept };
  const named = NAMES.find(([re]) => re.test(said))?.[1];
  const t = tidy(said.replace(COIN, " "));
  if (SEND.test(t)) {
    const anyway = ANYWAY.test(t);
    // Said twice, an order is still sent once.
    const it = kept.laid ?? (anyway ? kept.tried : undefined);
    if (!it) return { now: kept };
    return { now: { ...kept, laid: undefined, tried: it }, act: { do: "send", ...it, anyway } };
  }
  if (CLOSE.test(t)) return { now: kept, act: { do: "close", ...(named ? { coin: named } : {}) } };
  if (REST.test(t)) return { now: { ...kept, laid: undefined, tried: undefined }, act: { do: "rest" } };
  if (DROP.test(t) && (kept.laid || kept.tried))
    return { now: { ...kept, laid: undefined, tried: undefined }, act: { do: "drop" } };
  return { now: kept };
}

/** Every sentence of a conversation in order: what the last one does. */
export function follow(turns: string[], g: Ground): Act | undefined {
  let now: Following = {},
    act: Act | undefined;
  for (const t of turns) ({ now, act } = step(now, t, g));
  return act;
}

/** What the app found when it acted. Every figure comes from the exchange's own answer. */
export type Outcome =
  | { did: "sent"; coin: string; side: "long" | "short"; price: number; stop: number }
  /** Banns stepped in front of it. `why` is the reason it shows. */
  | { did: "held"; why: string }
  | { did: "closed"; coin: string; pnl?: number }
  | { did: "rested" }
  | { did: "dropped" }
  | { did: "failed"; problem?: "small" | "stop" | "funds" | "none" | "open" | "busy" };

const price = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 });
/** What Banns says about it. Without an outcome the app has not answered in time. */
export function told(o: Outcome | undefined, lang: "ko" | "en"): string {
  const ko = lang === "ko";
  if (!o) return ko ? "지금 처리하고 있어요. 화면에서 확인해 주세요." : "It is going through. Check your screen.";
  switch (o.did) {
    case "sent": {
      const side = ko ? (o.side === "long" ? "롱" : "숏") : o.side;
      return ko
        ? `넣었어요. ${o.coin} ${side}, ${price(o.price)}에 들어갔고 손절은 ${price(o.stop)}이에요.`
        : `It is in. ${o.coin} ${side} at ${price(o.price)}, stop at ${price(o.stop)}.`;
    }
    case "held":
      return o.why + (ko ? " 쉴래요, 아니면 그래도 넣을래요?" : " Rest, or send it anyway?");
    case "closed": {
      if (o.pnl === undefined) return ko ? `${o.coin} 정리했어요.` : `${o.coin} is closed.`;
      const usd = Math.abs(o.pnl).toLocaleString("en-US", { maximumFractionDigits: 2 });
      return ko
        ? `${o.coin} 정리했어요. ${usd}달러 ${o.pnl >= 0 ? "벌었어요" : "잃었어요"}.`
        : `${o.coin} is closed, ${o.pnl >= 0 ? "up" : "down"} ${usd} dollars.`;
    }
    case "rested":
      return ko ? "알겠어요. 10분 쉬어요." : "All right. Ten minutes off.";
    case "dropped":
      return ko ? "알겠어요. 접을게요." : "All right. Dropped.";
    case "failed": {
      const said: Record<string, string> = {
        small: ko ? "금액이 너무 작아서 안 들어갔어요." : "The amount is too small, so it did not go in.",
        stop: ko
          ? "틀릴 가격이 지금 가격 반대편이라 안 들어갔어요. 다시 정해 줄래요?"
          : "The stop is on the wrong side of the price. Set it again?",
        funds: ko ? "쓸 수 있는 돈이 모자라서 안 들어갔어요." : "There is not enough free money, so it did not go in.",
        none: ko ? "열린 포지션이 없어요." : "There is no open position.",
        open: ko ? "그 코인은 이미 들고 있어요. 먼저 정리해야 해요." : "You already hold that coin. Close it first.",
        busy: ko ? "앞의 주문이 아직 처리 중이에요." : "The order before this is still going through.",
      };
      const other = ko
        ? "거래소가 받지 않았어요. 주문은 안 들어갔어요."
        : "The exchange did not take it. Nothing was sent.";
      return said[o.problem ?? ""] ?? other;
    }
  }
}

/** Throws on anything that is not an outcome: it is the app's word about its own wallet. */
export function outcome(input: unknown): Outcome {
  const bad = () => Error("outcome");
  if (!input || typeof input !== "object") throw bad();
  const v = input as Record<string, unknown>;
  const coin = () => {
    if (typeof v.coin !== "string" || !/^[A-Z0-9]{2,10}$/.test(v.coin)) throw bad();
    return v.coin;
  };
  const num = (x: unknown, lo: number) => {
    if (typeof x !== "number" || !Number.isFinite(x) || x < lo || x > 1e12) throw bad();
    return x;
  };
  switch (v.did) {
    case "sent":
      if (v.side !== "long" && v.side !== "short") throw bad();
      return { did: "sent", coin: coin(), side: v.side, price: num(v.price, 1e-9), stop: num(v.stop, 1e-9) };
    case "held":
      if (typeof v.why !== "string" || !v.why.trim() || v.why.length > 200) throw bad();
      return { did: "held", why: v.why.replace(/[<>\s]+/g, " ").trim() };
    case "closed":
      return { did: "closed", coin: coin(), ...(v.pnl === undefined ? {} : { pnl: num(v.pnl, -1e12) }) };
    case "rested":
    case "dropped":
      return { did: v.did };
    case "failed": {
      const p = v.problem;
      if (p !== undefined && !["small", "stop", "funds", "none", "open", "busy"].includes(p as string)) throw bad();
      return { did: "failed", ...(p ? { problem: p as "small" } : {}) };
    }
  }
  throw bad();
}
