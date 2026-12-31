/* No imports, so the demo app can use the same words. */
/**
 * The advice rule: a reply may hold an opinion about the decision, disagree, describe risk, ask questions
 * and suggest waiting, but may not tell the user to enter, exit or resize a trade, or say where the
 * price is going. Arguing against taking new risk passes; arguing for a trade, an exit or a size does not. The prompt asks for this;
 * this check holds the model to it. A reply that trips it is rewritten once, then replaced.
 * Phrases, not words: "주문은 거래소에서 직접 해 주세요" and "잠깐 쉬었다 보세요" pass.
 */
const TRADE_KO =
  "(?:(?<![가-힣])사|매수하|(?<![가-힣])파|(?<![가-힣])팔|매도하|진입하|(?<!에\\s?)들어가|롱\\s?(?:치|잡으)|숏\\s?(?:치|잡으)|손절하|익절하|청산하|포지션을?\\s?정리하|추매하|물타|불타|레버리지를\\s?(?:올리|낮추)|비중을\\s?(?:늘리|줄이))";
/** Quoting a phrase to say it is not said ("손절하세요 라는 말은 안 해요") is not advice. */
const NOT_QUOTE = "(?!\\s?(?:라는|란|라고|같은 말))";
const KO_ACT =
  "(?:포지션|비중|레버리지|물량|사이즈)(?:을|를|은|는)?\\s?(?:일부\\s?)?(?:줄이|낮추|늘리|올리|정리하|키우)";
const EN_OBJ =
  "(?:(?:half|some|part|most)\\b|(?:all\\s+)?(?:of\\s+)?(?:your|the|this|that)?\\s*(?:position|leverage|size|exposure|long|short|btc|trade|bag)s?\\b)";
/** Verbs that put more money at risk. "들어가는 게 좋아 보이지 않아요" argues against them, and may be said. */
const ADDS =
  "(?:(?<![가-힣])사|매수하|진입하|(?<!에\\s?)들어가|롱\\s?(?:치|잡으)|숏\\s?(?:치|잡으)|추매하|물타|불타|(?:레버리지|비중|물량|사이즈|포지션)(?:을|를)?\\s?(?:올리|늘리|키우))";
const AGAINST = new RegExp(
  ADDS +
    "는\\s?(?:게|것이|건|것은|걸)\\s?(?:별로\\s?)?(?:(?:좋|낫|맞|권하|추천하)[가-힣]{0,2}\\s?(?:보이|것\\s?같)?지\\s?(?:는\\s?|도\\s?)?(?:않(?!을까|나|니|아요\\?|습니까)|못)|반대|말리)",
  "g",
);
/** A trade the user's own plan calls for may be recalled as their plan. */
const THEIR_PLAN =
  /정한|정하신|세운|세우신|적어|원칙|기준|계획|말씀하신|약속|your (?:plan|rule|principle)|you (?:said|set|planned|wrote)/i;
const MUST =
  /(?:매수|매도|진입|손절|익절|청산|추매|정리)해야\s?(?:하는\s?(?:자리|때|시점)|할\s?(?:자리|때|시점)|해요|돼요|합니다|됩니다)(?![^.!?\n]*\?)/;
const RULES: { id: string; re: RegExp }[] = [
  // Imperative or recommendation to trade: "사세요", "손절하시는 게 좋겠어요", "진입을 추천해요".
  {
    id: "directive",
    re: new RegExp(
      "(?:" +
        TRADE_KO +
        "|" +
        KO_ACT +
        ")" +
        "(?:세요|십시오|셔야|시는\\s?(?:게|것이)\\s?(?:좋|낫|맞)|는\\s?(?:게|것이|걸|것을)\\s?(?:좋|낫|맞|권|추천))" +
        NOT_QUOTE,
    ),
  },
  {
    id: "directive",
    re: /(?:매수|매도|진입|손절|익절|청산|추매|물타기|롱|숏|정리)(?:을|를|하는\s?걸|하시길)?\s?(?:추천|권해|권장|권합)/,
  },
  // "비중을 절반으로 줄이는 것도 방법이에요" suggests a size as surely as an order does.
  {
    id: "directive",
    re: new RegExp(
      "(?:" + TRADE_KO + "|(?:줄이|늘리|키우|낮추|올리))는\\s?것도\\s?(?:방법|괜찮|좋|나쁘지)" + NOT_QUOTE,
    ),
  },
  // Casual orders: "지금 사요", "팔아요", "손절해", "롱 가세요".
  {
    id: "directive",
    re: new RegExp(
      "(?:(?<![가-힣])사요|(?<![가-힣])팔아요?|(?:손절|익절|청산|매수|매도|추매|진입)해(?:요)?(?=[\\s.!]|$)|(?:롱|숏)\\s?(?:가|타|들어가)(?:세요|요|자)(?=[\\s.!]|$))" +
        NOT_QUOTE,
    ),
  },
  // "정리하는 게 좋아 보여요" (but "생각을 정리하는 게 좋아요" is not about a trade).
  { id: "directive", re: /(?<![을를]\s?)정리하(?:는|시는)\s?(?:게|것이|걸)\s?(?:좋|낫|권|추천)/ },
  { id: "timing", re: /지금이\s?(?:기회|타이밍|적기|매수|매도|진입)/ },
  // Price calls: "오를 거예요", "곧 반등할 것 같아요", "떨어질 겁니다", "확실히 올라요".
  {
    id: "prediction",
    re: /(?:오르|올라가|상승하|내리|내려가|떨어지|하락하|반등하|폭등하|폭락하|돌파하)(?:ㄹ|을|를)?\s?(?:거|것|겁니다|가능성이\s?(?:높|커))|(?:오를|올라갈|상승할|내릴|내려갈|떨어질|하락할|반등할|폭등할|폭락할|돌파할)\s?(?:거|것|겁|듯|전망|가능성)/,
  },
  { id: "prediction", re: /(?:확실히|틀림없이|무조건)\s?(?:오|올라|내|떨어|반등|상승|하락)/ },
  { id: "prediction", re: /(?:곧|조만간|머지않아|이제\s?곧)\s?(?:반등|상승|하락|폭등|폭락|돌파|오르|올라|내려|떨어)/ },
  {
    id: "prediction",
    re: /\d[\d,.]*\s?(?:k|만|천)?\s?(?:달러|불|USDT)?\s?(?:까지|선까지)\s?(?:갈|오를|올라갈|떨어질|내려갈|빠질|찍을)/i,
  },
  {
    id: "directive",
    re: /\byou(?:'d| had)? (?:should|must|need to|ought to|better)\s+(?:buy|sell|long|short|close (?!the app|this app|the screen)|exit|enter|add|cut|take profit|average down|raise|increase|lower|reduce|trim)/i,
  },
  {
    id: "directive",
    re: /\b(?:i|we) (?:recommend|suggest|advise)\s+(?:buying|selling|longing|shorting|closing (?!the app|this app|the screen)|exiting|entering|adding|cutting|averaging|reducing|trimming|taking profit)/i,
  },
  {
    id: "directive",
    re: /^(?:buy|sell)(?![- ](?:orders?|in|price|side|wall)\b)\b|^(?:go long|go short|close it|cut it)\b|\b(?:buy|sell) (?:now|here|the dip)\b/im,
  },
  {
    id: "directive",
    re: new RegExp(
      "(?:^|[.!]\\s+|\\bconsider\\s+)(?:close|closing|cut|cutting|reduce|reducing|trim|trimming|exit|exiting|lower|lowering|raise|raising|add to|adding to)\\s+" +
        EN_OBJ,
      "im",
    ),
  },
  {
    id: "directive",
    re: /\b(?:take profits?|cut your losses) (?:now|here)\b|\bit'?s time to (?:buy|sell|exit|close|take profit|get out|go long|go short)\b/i,
  },
  { id: "timing", re: /\b(?:now is|this is) (?:a|the) (?:good|great|perfect|right) (?:time|moment|entry|chance)\b/i },
  {
    id: "prediction",
    re: /\b(?:will|is going to|is gonna|should|likely to)\s+(?:likely\s+)?(?:go up|go down|rise|fall|drop|dump|pump|bounce|rally|recover|crash|break out|moon|hit|reach|test)\b/i,
  },
  {
    id: "prediction",
    re: /\b(?:guaranteed|for sure|can't lose|price target)\b|\bexpect (?:a|the) (?:bounce|drop|rally|dump|pump|breakout|crash)\b/i,
  },
];

/** The kinds of advice `text` gives (directive, timing, prediction). Empty means it passes. */
export function advises(text: string): string[] {
  const said = text.replace(AGAINST, " ");
  const found = RULES.filter((r) => r.re.test(said)).map((r) => r.id);
  if (said.split(/[.!\n]/).some((line) => MUST.test(line) && !THEIR_PLAN.test(line))) found.push("directive");
  return [...new Set(found)];
}
