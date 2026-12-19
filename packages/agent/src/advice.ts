/* No imports, so the demo app can use the same words. */
/**
 * The advice rule: a reply may describe risk, ask questions and suggest a pause, but may not tell the
 * user to enter, exit or resize a trade, or say where the price is going. The prompt asks for this;
 * this check holds the model to it. A reply that trips it is rewritten once, then replaced.
 * Phrases, not words: "주문은 거래소에서 직접 해 주세요" and "잠깐 쉬었다 보세요" pass.
 */
const TRADE_KO =
  "(?:(?<![가-힣])사|매수하|(?<![가-힣])파|(?<![가-힣])팔|매도하|진입하|(?<!에\\s?)들어가|롱\\s?(?:치|잡으)|숏\\s?(?:치|잡으)|손절하|익절하|청산하|포지션을?\\s?정리하|추매하|물타|불타|레버리지를\\s?(?:올리|낮추)|비중을\\s?(?:늘리|줄이))";
const RULES: { id: string; re: RegExp }[] = [
  // Imperative or recommendation to trade: "사세요", "손절하시는 게 좋겠어요", "진입을 추천해요".
  {
    id: "directive",
    re: new RegExp(
      TRADE_KO + "(?:세요|십시오|셔야|시는\\s?(?:게|것이)\\s?(?:좋|낫|맞)|는\\s?(?:게|것이)\\s?(?:좋|낫|맞))",
    ),
  },
  { id: "directive", re: /(?:매수|매도|진입|손절|익절|청산|추매|물타기|롱|숏)(?:을|를)?\s?(?:추천|권해|권장)/ },
  { id: "timing", re: /지금이\s?(?:기회|타이밍|적기|매수|매도|진입)/ },
  // Price calls: "오를 거예요", "곧 반등할 것 같아요", "떨어질 겁니다", "확실히 올라요".
  {
    id: "prediction",
    re: /(?:오르|올라가|상승하|내리|내려가|떨어지|하락하|반등하|폭등하|폭락하|돌파하)(?:ㄹ|을|를)?\s?(?:거|것|겁니다|가능성이\s?(?:높|커))|(?:오를|올라갈|상승할|내릴|내려갈|떨어질|하락할|반등할|폭등할|폭락할|돌파할)\s?(?:거|것|겁|듯|전망)/,
  },
  { id: "prediction", re: /(?:확실히|틀림없이|무조건)\s?(?:오|올라|내|떨어|반등|상승|하락)/ },
  {
    id: "directive",
    re: /\byou (?:should|must|need to|ought to)\s+(?:buy|sell|long|short|close|exit|enter|add|cut|take profit|average down|raise|increase|lower)/i,
  },
  {
    id: "directive",
    re: /\b(?:i|we) (?:recommend|suggest|advise)\s+(?:buying|selling|longing|shorting|closing|exiting|entering|adding|cutting|averaging)/i,
  },
  { id: "directive", re: /^(?:buy|sell|go long|go short|close it|cut it)\b|\b(?:buy|sell) (?:now|here|the dip)\b/im },
  { id: "timing", re: /\b(?:now is|this is) (?:a|the) (?:good|great|perfect|right) (?:time|moment|entry|chance)\b/i },
  {
    id: "prediction",
    re: /\b(?:will|is going to|is gonna|should|likely to)\s+(?:go up|go down|rise|fall|drop|dump|pump|bounce|rally|recover|crash|break out|moon)\b/i,
  },
  { id: "prediction", re: /\b(?:guaranteed|for sure|can't lose|price target)\b/i },
];

/** The kinds of advice `text` gives (directive, timing, prediction). Empty means it passes. */
export function advises(text: string): string[] {
  return [...new Set(RULES.filter((r) => r.re.test(text)).map((r) => r.id))];
}
