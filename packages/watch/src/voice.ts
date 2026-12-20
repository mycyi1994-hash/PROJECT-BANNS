import {
  expired,
  changeSource,
  distance,
  distanceText,
  valid,
  type State,
  type Incident,
  type Language,
  type Snapshot,
} from "./engine";

export const intents = ["why", "now", "rule", "trade", "compare", "position", "unknown"] as const;
export type Intent = (typeof intents)[number];
/** Weighing a trade out loud ("더 탈까?", "물타야 하나", "should I add"): talked through, not just refused. */
export const URGE =
  /(?:살|팔|탈|들어갈|진입할|더\s*넣을|추매할|물탈|손절할|익절할|정리할|청산할|잡을|올릴|키울)까|물타|불타기|불탈|올인|몰빵|풀시드|\bshould i\b.{0,12}\b(?:buy|sell|add|long|short|close|cut|enter|average|go (?:long|short|in|all)|take (?:profit|the)|double)\b|\b(?:thinking (?:of|about)|want to|wanna|gonna)\b.{0,30}\b(?:long|short|buy|sell|add|enter|average|cut|close (?:it|my|the|this|out|half))\b|\ball[- ]in\b|\b(?:average down|win it back|make it back)\b/i;
export function classify(text: string): Intent {
  if (URGE.test(text)) return "trade";
  if (
    /어떻게 ?(?:해야|하면|할까)|뭘 ?해야|what (?:should|do) i do|what now|정리|주문|매[수도]|닫아|팔아|사줘|사 줘|빼줘|출금|송금|바꿔|해지|취소|청산해|(?:올려|내려|줄여|늘려|넣어|추가해) ?(?:줘|주세요|줄래)|sell|buy|trade|close (?:it|that|out|the|my|this)|order|transfer|withdraw|change (?:the|my|this)|cancel|add margin|reduce (?:it|my|the)|increase (?:it|my|the)/i.test(
      text,
    )
  )
    return "trade";
  if (
    /아까|방금보다|나아졌|좋아졌|나빠졌|위험해졌|더 위험|괜찮아|안전해|멀어졌|가까워졌|better|worse|safer|since (?:then|before|earlier)|compared|than before|improv/i.test(
      text,
    )
  )
    return "compare";
  if (/왜|이유|전화|무슨 ?일|달라|바뀌|변했|변화|why|what happened|what's going on|changed|trigger/i.test(text))
    return "why";
  if (/규칙|기준|시간|언제까지|rule|until|threshold/i.test(text)) return "rule";
  if (
    /포지션|진입|평단|수익|손익|손실|이익|벌었|잃었|레버리지|몇 ?배|수량|몇 ?개|얼마나 ?들어|pnl|profit|loss|entry|leverage|size|position|how much (?:am i|did i)/i.test(
      text,
    )
  )
    return "position";
  if (
    /지금|현재|거리|가격|어때|상태|남았|청산|다시|위험|괜찮|now|current|left|status|check|price|distance|how close|safe|danger|am i ok/i.test(
      text,
    )
  )
    return "now";
  return "unknown";
}
const ACK =
  "(?:알겠어(?:요)?|알았어(?:요)?|알겠습니다|알았습니다|확인했어(?:요)?|확인했습니다|확인 완료|확인|위험 ?확인(?:했어(?:요)?|했습니다| 완료)?|오케이|ok|okay|got it|understood|acknowledged|acknowledge(?: risk)?|risk acknowledged|i see|roger)";
const FILLER =
  "(?:응|어|아|음|네|넵|예|그래|ㅇㅇ|ㅇㅋ|오키|좋아|됐고|됐어|됐다|그래그래|yes|yeah|yep|alright|all right|fine|sure|okay then)";
const ACK_RE = new RegExp(
  "^(?:" +
    FILLER +
    " ){0,2}(?:" +
    ACK +
    "|ㅇㅋ|오키)(?: " +
    ACK +
    ")?(?: (?:고마워(?:요)?|감사합니다|thanks|thank you))?(?: (?:끊어(?:요|도 돼|줘)?|끊을게(?:요)?|끊자|bye|goodbye|hang up))?$",
);
/**
 * A short "got it" on a call: the owner has heard the alert. Local rules only, so the language model
 * can never acknowledge for the owner. Anything with a question or an order in it is not an
 * acknowledgment ("알겠어, 근데 지금은?", "확인해 줘", "ok close it").
 */
export function acknowledges(text: string): boolean {
  if (typeof text !== "string" || /[?？]/.test(text) || classify(text) === "trade") return false;
  const s = text
    .toLowerCase()
    .replace(/[.,!~…·]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > 0 && s.length <= 40 && ACK_RE.test(s);
}
/**
 * One line on how the gap moved since the first alert, for "how about now?". Only from verified
 * readings; nothing when there is no fresh reading or no incident.
 */
export function sinceAlert(s: State, now: number, r?: Incident, lang: Language = s.rule.lang) {
  const c = s.current;
  if (!r || !c || s.health !== "ok" || !valid(c, now) || distance(c) <= 0) return undefined;
  const d0 = distance(r.trigger),
    d1 = distance(c),
    step = Math.abs(d1 - d0).toFixed(2);
  const at = kstTime(r.trigger.at).slice(0, 5);
  if (Math.abs(d1 - d0) < 0.05)
    return lang === "ko" ? `처음 알린 ${at}과 거의 같아요.` : `About the same as at the first alert, ${at}.`;
  return lang === "ko"
    ? `처음 알린 ${at}보다 ${step}%p ${d1 > d0 ? "멀어졌어요" : "가까워졌어요"}.`
    : `${step} points ${d1 > d0 ? "further away" : "closer"} than at the first alert, ${at}.`;
}
/** What the call says after an acknowledgment, just before it hangs up. */
export function closing(r: Incident | undefined, lang: Language) {
  const again = r?.recalled === undefined;
  return lang === "ko"
    ? "확인했어요. 감시는 계속할게요." +
        (again ? " 더 가까워져서 1% 안으로 들어오면 한 번 더 전화할게요." : "") +
        " 끊을게요."
    : "Acknowledged. I'll keep watching." +
        (again ? " If it gets closer, inside one percent, I'll call once more." : "") +
        " Goodbye.";
}
export const kstTime = (at: number) => new Date(at + 9 * 3600000).toISOString().slice(11, 19);
export const price = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 4 });
const HEATED =
  /복구|만회|본전|화나|화가|짜증|열받|미치겠|멘탈|털렸|물렸|억울|한방|몰빵|올인|\b(?:win it back|make it back|get even|tilt|angry|fomo|all[- ]in)\b/i;
/**
 * Talking a trade through on the phone, the way a teammate would: no order, no verdict, no price call.
 * Three questions, one at a time (why now, where it would be wrong, what it may cost), then the owner's
 * own answers said back, with a short pause suggested. Their words are only repeated, never judged.
 */
export type TalkThrough = { step: number; said: string[]; reminded?: number };
const TALK = {
  ko: [
    "이번에 들어가려는 이유를 한 문장으로 말해 볼래요?",
    "알겠어요. 이 판단이 틀렸다고 볼 지점은 어디예요?",
    "마지막으로, 이번 매매에서 잃어도 괜찮은 금액은 얼마예요?",
  ],
  en: [
    "In one sentence, why this trade now?",
    "Got it. Where would you say you were wrong?",
    "Last one: how much are you ready to lose on it?",
  ],
};
const quote = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 40 ? t.slice(0, 40) + "…" : t;
};
export function talkStart(text: string, lang: Language): { talk: TalkThrough; words: string } {
  const t = (ko: string, en: string) => (lang === "ko" ? ko : en);
  const heated = HEATED.test(text)
    ? t(
        "마음이 급한 게 느껴져요. 잠깐 같이 정리해 봐요. ",
        "I can hear this feels urgent. Let's slow down for a moment. ",
      )
    : "";
  return {
    talk: { step: 0, said: [] },
    words:
      t(
        "전화로는 조회만 할 수 있어서 주문은 못 하고, 하라 말라 하지도 않을게요. ",
        "On a call I am read-only: I can't place orders, and I won't tell you yes or no. ",
      ) +
      heated +
      TALK[lang][0],
  };
}
const TERMS: [RegExp, string, string][] = [
  [
    /청산|liquidat/i,
    "청산은 빌린 돈으로 한 거래가 너무 불리해져서, 거래소가 포지션을 강제로 닫는 일이에요. 예상 청산가는 그 일이 생길 것으로 보이는 가격이에요.",
    "Liquidation is when a leveraged trade goes so far against you that the exchange closes it by force. The estimated liquidation price is where that would happen.",
  ],
  [
    /레버리지|배율|leverage/i,
    "레버리지는 내 돈보다 크게 거래하는 배수예요. 10배면 가격이 10% 불리하게 움직일 때 원금을 거의 다 잃어요.",
    "Leverage is how many times your own money you trade with. At 10x, a 10% move against you takes almost all of it.",
  ],
  [
    /표시가격|마크|mark price/i,
    "표시가격은 거래소가 청산을 판단할 때 쓰는 기준 가격이에요. 마지막 거래 가격과 조금 다를 수 있어요.",
    "The mark price is the reference price the exchange uses to decide liquidation. It can differ a little from the last trade.",
  ],
  [
    /증거금|margin/i,
    "증거금은 포지션을 유지하려고 맡겨 둔 내 돈이에요.",
    "Margin is your own money held to keep the position open.",
  ],
  [/롱|long/i, "롱은 가격이 오르면 이익이 나는 포지션이에요.", "A long gains when the price goes up."],
  [/숏|short/i, "숏은 가격이 내리면 이익이 나는 포지션이에요.", "A short gains when the price goes down."],
];
/** "청산이 뭐예요?": the word explained in plain words, with no account numbers. */
export function explains(text: string, lang: Language): string | undefined {
  if (
    !/뭐(?:예요|에요|야|지|죠|임)|무슨 ?뜻|뜻이|이란|란 게|what(?:'s| is| does)\b.*\b(?:mean|liquidation|leverage|mark|margin|long|short)\b/i.test(
      text,
    )
  )
    return undefined;
  const hit = TERMS.find(([re]) => re.test(text));
  return hit ? (lang === "ko" ? hit[1] : hit[2]) : undefined;
}
/** Words that only a question about the account uses. "왜냐면" is an answer, not a question. */
const ASKS =
  /얼마|몇|왜(?!냐)|어때|어떻|괜찮|안전|뭐야|뭐지|언제|남았|\b(?:how|what|why|when|is it|am i|are we|did it|does it|can you|tell me)\b/i;
/**
 * During a talk-through, the owner's reply is the answer unless it asks about the account.
 * Speech-to-text rarely writes "?", so "청산가까지 얼마나 남았어" or "is it safe now" must still
 * reach the account answer: a question mark, or a question word with an account intent, wins.
 */
export function answersTalk(text: string) {
  if (/[?？]/.test(text)) return false;
  const kind = classify(text);
  return !(kind !== "unknown" && (kind !== "trade" || !URGE.test(text)) && ASKS.test(text));
}
/** The question still waiting in a talk-through, said again after an account answer. */
export function talkPending(talk: TalkThrough, lang: Language) {
  // Once per question: repeating it after every account answer sounds like a script.
  if (talk.reminded === talk.step) return "";
  talk.reminded = talk.step;
  return (lang === "ko" ? " 아까 질문으로 돌아가면, " : " Back to my question: ") + TALK[lang][talk.step];
}
/**
 * Only weighing a trade out loud starts a talk-through. "네가 정리해 줘" or "close it" asks for an
 * order, which a read-only call answers in one line.
 */
export const weighs = (text: string) => URGE.test(text);
/** The owner answered the current question. `done` when all three are answered. */
export function talkNext(talk: TalkThrough, text: string, lang: Language): { words: string; done: boolean } {
  const said = [...talk.said, quote(text)];
  talk.said = said;
  talk.step++;
  if (talk.step < TALK[lang].length) return { words: TALK[lang][talk.step], done: false };
  return {
    done: true,
    words:
      lang === "ko"
        ? `정리하면 이유는 "${said[0]}", 틀렸다고 볼 곳은 "${said[1]}", 잃어도 되는 건 "${said[2]}"라고 하셨어요. 결정은 거래소에서 직접 해 주세요. 주문 전에 5분만 쉬어 보는 것도 방법이에요. 더 물어보시거나 '알겠어'라고 해 주세요.`
        : `So: the reason is "${said[0]}", you'd be wrong at "${said[1]}", and you're ready to lose "${said[2]}". The decision is yours, on your exchange. Taking five minutes before the order is an option. Ask me more, or say 'got it'.`,
  };
}
/** Only these templates can emit prices. The model has no write or acknowledgment channel. */
export function answer(s: State, intent: Intent, now: number, r?: Incident, lang: Language = s.rule.lang): string {
  const t = (ko: string, en: string) => (lang === "ko" ? ko : en);
  if (intent === "trade")
    return t(
      "사라 팔라는 말씀은 못 드리고, 전화로는 조회만 할 수 있어서 제가 주문하거나 정리할 수도 없어요. 포지션을 줄이거나 증거금을 넣는 건 바이낸스 앱에서 직접 하실 수 있어요.",
      "I can't tell you to buy or sell, and on a call I am read-only, so I can't place or close anything. Reducing the position or adding margin is done in your Binance app.",
    );
  if (intent === "unknown")
    return t(
      "전화한 이유, 지금 청산가까지의 거리, 포지션 손익, 아까보다 나아졌는지 물어보세요. 다 들었으면 '알겠어'라고 말해 주세요.",
      "Ask why I called, how close you are now, your profit or loss, or whether it got better. Say 'got it' when you're done.",
    );
  if (!s.active || expired(s, now))
    return t("감시 시간이 끝났어요. 거래소를 직접 확인해 주세요.", "Monitoring has ended. Check your exchange.");
  if (intent === "rule")
    return t(
      (s.rule.continuous ? "직접 중지할 때까지 " : "한국 시간 " + kstTime(s.rule.until).slice(0, 5) + "까지 ") +
        s.rule.threshold +
        "% 이하에서 " +
        s.rule.delay +
        "초간 지켜봐요. 1% 이하면 기다리지 않고 다시 확인해요.",
      (s.rule.continuous
        ? "Until you stop the watch, "
        : "Until " + kstTime(s.rule.until).slice(0, 5) + " Korea time, ") +
        "the limit is " +
        s.rule.threshold +
        " percent for " +
        s.rule.delay +
        " seconds. At one percent I recheck immediately.",
    );
  if (s.health === "closed")
    return t(
      "감시하던 포지션이 더 이상 조회되지 않아요. 거래소에서 직접 확인해 주세요.",
      "The position is no longer open. Verify this on the exchange.",
    );
  const c = s.current;
  if (!c || s.health !== "ok" || !valid(c, now))
    return t(
      "최신 계좌 값을 확인하지 못했어요. 거래소에서 직접 확인해 주세요.",
      "I cannot verify a current reading. Check your exchange directly.",
    );
  if (distance(c) <= 0)
    return t(
      "표시가격이 예상 청산가에 도달했거나 지났어요. 실제 청산 여부는 거래소에서 확인해 주세요.",
      "The mark has reached or passed the estimate. Check the exchange to confirm the outcome.",
    );
  if (intent === "why" && r) {
    const b = changeSource(r) === "unknown" ? undefined : r.before,
      x = r.trigger;
    const mark = b && b.mark !== x.mark ? price(b.mark) + " → " + price(x.mark) : price(x.mark);
    const liq = b && b.liq !== x.liq ? price(b.liq) + " → " + price(x.liq) : price(x.liq);
    const ko =
      b && b.liq !== x.liq
        ? "예상 청산가가 " + price(b.liq) + "에서 " + price(x.liq) + "로 바뀌었어요."
        : "당시 예상 청산가는 " + price(x.liq) + "였어요.";
    const crossing = distance(x) <= 0;
    const estimateChanged = b && b.liq !== x.liq;
    return t(
      "감지 당시 " +
        (b && b.mark === x.mark
          ? "표시가격은 " + mark + " 그대로였어요."
          : b
            ? "표시가격이 " + price(b.mark) + "에서 " + price(x.mark) + "로 바뀌었어요."
            : "표시가격은 " + mark + "였어요.") +
        " " +
        ko +
        " " +
        (crossing
          ? "당시 예상 청산가에 도달했어요."
          : "거리가 " + distanceText(x) + "라서 " + r.rule.threshold + "% 기준에 걸렸어요.") +
        (estimateChanged ? " 청산가가 바뀐 원인은 이 조회로 알 수 없어요." : ""),
      "At detection the mark was " +
        mark.replace(" → ", " moving to ") +
        ". Estimated liquidation was " +
        liq.replace(" → ", " moving to ") +
        ". " +
        (crossing
          ? "The estimate was reached."
          : "The distance was " + distanceText(x) + ", inside your " + r.rule.threshold + "% limit.") +
        (estimateChanged ? " This reading does not tell us why the estimate changed." : ""),
    );
  }
  if (intent === "position") return holding(c, lang) ?? answer(s, "now", now, r, lang);
  if (intent === "compare") {
    const base = r?.checkpoint ?? r?.trigger;
    if (!base) return answer(s, "now", now, r, lang);
    const d0 = distance(base),
      d1 = distance(c),
      seen = r?.checkpoint ? t("확인하신 ", "you acknowledged at ") : t("감지한 ", "detection at ");
    const moved = Math.abs(d1 - d0) < 0.05 ? "same" : d1 > d0 ? "away" : "toward";
    return t(
      kstTime(base.at) +
        " " +
        seen +
        "때보다 청산가까지 거리가 " +
        distanceText(base) +
        "에서 " +
        distanceText(c) +
        (moved === "same" ? "로 거의 같아요." : moved === "away" ? "로 멀어졌어요." : "로 가까워졌어요.") +
        (base.mark === c.mark
          ? " 표시가격은 " + price(c.mark) + " 그대로"
          : " 표시가격은 " + price(base.mark) + "에서 " + price(c.mark)) +
        (base.liq !== c.liq ? ", 예상 청산가는 " + price(base.liq) + "에서 " + price(c.liq) : "") +
        "예요.",
      "Compared with " +
        seen +
        kstTime(base.at) +
        ", the distance to liquidation went from " +
        distanceText(base) +
        " to " +
        distanceText(c) +
        (moved === "same" ? ", about the same." : moved === "away" ? ", further away." : ", closer.") +
        (base.mark === c.mark
          ? " The mark is unchanged at " + price(c.mark)
          : " The mark went from " + price(base.mark) + " to " + price(c.mark)) +
        (base.liq !== c.liq ? ", estimated liquidation from " + price(base.liq) + " to " + price(c.liq) : "") +
        ".",
    );
  }
  return t(
    kstTime(c.at).slice(0, 5) +
      " 기준, 비트코인 " +
      (c.side === "LONG" ? "롱" : "숏") +
      " 표시가격은 " +
      price(c.mark) +
      ", 예상 청산가는 " +
      price(c.liq) +
      "예요. 차이는 " +
      price(Math.abs(c.mark - c.liq)) +
      " USDT, 약 " +
      distanceText(c) +
      "예요.",
    "As of " +
      kstTime(c.at).slice(0, 5) +
      " Korea time, the BTC " +
      c.side.toLowerCase() +
      " mark is " +
      price(c.mark) +
      ", estimated liquidation " +
      price(c.liq) +
      ". The gap is " +
      price(Math.abs(c.mark - c.liq)) +
      " USDT, about " +
      distanceText(c) +
      ".",
  );
}

const usdt = (n: number) => price(Math.round(Math.abs(n) * 100) / 100);
/** Size, entry, leverage and unrealized profit or loss, all computed from the verified reading. */
export function holding(c: Snapshot, lang: Language): string | undefined {
  if (c.size === undefined || c.entry === undefined) return undefined;
  const pnl = (c.side === "LONG" ? 1 : -1) * (c.mark - c.entry) * c.size;
  const flat = Math.abs(pnl) < 0.005;
  return lang === "ko"
    ? "비트코인 " +
        (c.side === "LONG" ? "롱 " : "숏 ") +
        price(c.size) +
        "개, 진입가 " +
        price(c.entry) +
        (c.leverage ? ", 레버리지 " + c.leverage + "배" : "") +
        "예요. 표시가격 " +
        price(c.mark) +
        " 기준 미실현 " +
        (flat ? "손익은 거의 0이에요." : (pnl > 0 ? "이익 " : "손실 ") + usdt(pnl) + " USDT예요.")
    : "BTC " +
        c.side.toLowerCase() +
        ", " +
        price(c.size) +
        " BTC from " +
        price(c.entry) +
        (c.leverage ? " at " + c.leverage + "x" : "") +
        ". At a mark of " +
        price(c.mark) +
        ", unrealized " +
        (flat ? "profit or loss is about zero." : (pnl > 0 ? "profit is " : "loss is ") + usdt(pnl) + " USDT.");
}

/** The first thing said once the call is verified: why, where it stands now, the position, then an invitation. */
export function opening(s: State, now: number, r?: Incident, lang: Language = s.rule.lang): string {
  const fixed = s.rule.arm === "fixed";
  const instruction = lang === "ko"
    ? "고정 안내입니다. 들으신 뒤 반스 앱에서 두 질문에 답하고 확인해 주세요."
    : "This is a recorded alert. Answer both questions in the Banns app and confirm there.";
  const current = answer(s, "now", now, r, lang);
  // A second call leads with what changed since the owner last heard, not with the original trigger.
  const again =
    r?.recalled !== undefined && (r.finished === undefined ? r.acknowledged !== undefined : r.finished < r.recalled);
  const fresh = !!s.current && s.health === "ok" && valid(s.current, now) && distance(s.current) > 0;
  // The first call says why in one sentence; "왜 전화했어" gives the before-and-after readings.
  const why = again
    ? answer(s, "compare", now, r, lang)
    : r && fresh
      ? lang === "ko"
        ? "정하신 기준 " + r.rule.threshold + "% 안으로 들어와서 전화했어요."
        : "I'm calling because you're inside your " + r.rule.threshold + " percent limit."
      : answer(s, "why", now, r, lang);
  // A first call stays short: one reason, one number, then what can be asked. Prices wait for a question.
  if (!again && r && fresh)
    return lang === "ko"
      ? why +
          " 지금 청산가까지 약 " +
          distanceText(s.current!) +
          " 남았어요. " + (fixed ? instruction : "'지금은?', '내 포지션은?'처럼 물어보시고, 다 들었으면 '알겠어'라고 말해 주세요.")
      : why +
          " You are about " +
          distanceText(s.current!) +
          " from liquidation. " + (fixed ? instruction : "Ask 'how about now' or 'my position', and say 'got it' when you're done.");
  const c = s.current && s.health === "ok" && valid(s.current, now) ? holding(s.current, lang) : undefined;
  return [
    again
      ? lang === "ko"
        ? "다시 전화드렸어요. 청산가 1% 안으로 들어왔어요."
        : "Calling again: you are now inside one percent of liquidation."
      : undefined,
    why === current ? current : why + " " + current,
    c,
    fixed ? instruction : lang === "ko"
      ? "궁금한 걸 물어보시고, 다 들었으면 '알겠어'라고 말해 주세요."
      : "Ask me anything about it, or say 'got it' when you're done.",
  ]
    .filter(Boolean)
    .join(" ");
}

export type Band = "urgent" | "inside" | "outside";
export const band = (c: Snapshot, threshold: number): Band =>
  distance(c) <= 1 ? "urgent" : distance(c) <= threshold ? "inside" : "outside";
/** Said without being asked when, during a verified call, the position crosses a band. */
export function shift(c: Snapshot, from: Band, to: Band, threshold: number, lang: Language): string | undefined {
  if (from === to) return undefined;
  const d = distanceText(c);
  if (lang === "ko")
    return to === "urgent"
      ? "방금 청산가까지 " +
          d +
          "로 1% 안에 들어왔어요. 표시가격 " +
          price(c.mark) +
          ", 예상 청산가 " +
          price(c.liq) +
          "예요."
      : to === "inside"
        ? "방금 거리가 " +
          d +
          "로 " +
          threshold +
          "% 기준 안" +
          (from === "urgent" ? "이지만 1% 밖으로 나왔어요." : "으로 들어왔어요.")
        : "방금 거리가 " + d + "로 " + threshold + "% 기준 밖으로 나갔어요.";
  return to === "urgent"
    ? "Update: the distance is now " +
        d +
        ", inside one percent. Mark " +
        price(c.mark) +
        ", estimated liquidation " +
        price(c.liq) +
        "."
    : to === "inside"
      ? "Update: the distance is now " +
        d +
        (from === "urgent" ? ", back outside one percent but inside " : ", back inside ") +
        threshold +
        " percent."
      : "Update: the distance is now " + d + ", outside your " + threshold + " percent limit.";
}

/** A draft only. Require one unambiguous percentage and KST clock time. */
export function parseDraft(text: string) {
  const hours = ["한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열", "열한", "열두"];
  const raw = text
    .trim()
    .toLowerCase()
    .replace(/자정/g, "0시").replace(/정오/g, "12시")
    .replace(/퍼센트|프로|percent/g, "%")
    .replace(/(열한|열두|아홉|여덟|일곱|여섯|다섯|한|두|세|네|열)(?=\s*시)/g, (h) => String(hours.indexOf(h) + 1))
    .replace(/(?<![가-힣])([일이삼])(?=\s*%)/g, (n) => String("일이삼".indexOf(n) + 1))
    .replace(/(\d+)\s*시\s*반/g, "$1시 30분");
  if (
    /취소|변경하지|하지 ?마|말고|아니|don't|not |cancel|내일모레|이더|솔라나|리플|도지|바이낸스코인|\b(?:eth|ethereum|sol|solana|xrp|bnb|doge|ada|sui|avax)(?:usdt)?\b|utc|gmt|[-+]\s*\d|\d{3,}\s*시/i.test(
      raw,
    )
  )
    return null;
  const pct = [...raw.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*%/g)];
  const clocks = [
    ...raw.matchAll(
      /(아침|오전|오후|저녁|새벽|밤|낮)?\s*(?<!\d)(\d{1,2})(?::(\d{2})|\s*시(?:\s*(\d+)\s*분)?|(?=\s*(?:am|pm)))\s*(am|pm)?/g,
    ),
  ];
  if (pct.length !== 1 || clocks.length !== 1) return null;
  const [, part, hour, colon, min, en] = clocks[0];
  let h = Number(hour);
  const threshold = Number(pct[0][1]),
    minutes = Number(colon ?? min ?? 0);
  if (threshold < 1 || threshold > 3 || h > 23 || minutes > 59 || (en && part) || ((part || en) && (h > 12 || !h)))
    return null;
  if (part || en) h = (h % 12) + (["오후", "저녁", "낮"].includes(part) || (part === "밤" && h !== 12) || en === "pm" ? 12 : 0);
  return { threshold, end: String(h).padStart(2, "0") + ":" + String(minutes).padStart(2, "0") };
}

/** Recognize watch requests before general chat or vault rules. No device action occurs here. */
export function watchPrompt(input: string) {
  const q = input.toLowerCase();
  const request =
    /깨워|야간\s*감시|지켜봐|지켜보|감시해|wake me|night\s*watch|watch (?:my |the )?(?:btc|bitcoin|position)/.test(q);
  const alert =
    /(?:청산|liquidation|btc|비트코인).*(?:알림|전화|call|alert|notify)|(?:call|alert|notify) me.*(?:%|btc|liquidation)|(?:청산|btc|비트코인).*(?:%|퍼센트|남으면|가까워지면).*알려/.test(
      q,
    );
  if (!request && !alert) return null;
  // A generic assistant must never turn a monitoring request into a trade.
  if (
    /주문|손절|팔아|매[수도]|출금|송금|청산해|정리해|sell|buy|withdraw|transfer|place an order|close (my|it|the)/.test(
      q,
    )
  )
    return { kind: "readOnly" } as const;
  if (/취소|그만|중지|종료해|감시\s*종료|꺼\s*줘|해제|하지\s*마|cancel|stop|disable|don't/.test(q))
    return { kind: "manage" } as const;
  const rule = parseDraft(input);
  if (rule) return { kind: "draft", rule } as const;
  return { kind: /상태|현황|지금|status|active|now/.test(q) ? "manage" : "clarify" } as const;
}
