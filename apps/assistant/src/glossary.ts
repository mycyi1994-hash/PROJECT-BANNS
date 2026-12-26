import type { Bi } from "./i18n";

/** Plain-words explanations. Used by the assistant's answers and by tap-to-explain in the thread. */
export type Term = {
  id: string;
  /** Matched against lowercased text with spaces removed. */
  match: RegExp;
  /** Words to underline inside an answer, per language. */
  words: [string[], string[]];
  term: Bi;
  short: Bi;
  /** A prompt that takes the idea one step further. */
  next?: Bi;
};

export const GLOSSARY: Term[] = [
  {
    id: "liquidation",
    match: /청산|liquidat/,
    words: [["청산가", "청산"], ["liquidation price", "liquidation", "liquidates", "liquidated"]],
    term: ["청산", "Liquidation"],
    short: ["빌린 돈으로 한 거래가 너무 불리해져서, 거래소가 포지션을 강제로 닫는 일이에요.", "When a leveraged trade moves too far against you, the exchange closes the position by force."],
    next: ["BTC 롱 청산 위험 알려줘", "How close is my BTC long to liquidation?"],
  },
  {
    id: "funding",
    match: /펀딩|funding/,
    words: [["펀딩비", "펀딩"], ["funding rate", "funding"]],
    term: ["펀딩비", "Funding"],
    short: ["선물 가격이 현물 가격에서 멀어지지 않게, 롱과 숏이 정해진 시간마다 주고받는 돈이에요.", "A payment longs and shorts exchange on a schedule, so the futures price stays near the spot price."],
    next: ["수수료 얼마 냈어", "How much did I pay in fees?"],
  },
  {
    id: "leverage",
    match: /레버리지|leverage|몇배/,
    words: [["레버리지"], ["leverage"]],
    term: ["레버리지", "Leverage"],
    short: ["내 돈보다 큰 금액으로 거래하는 거예요. 10배면 가격이 10% 반대로 가도 증거금이 거의 다 사라져요.", "Trading a larger amount than you put in. At 10x, a 10% move against you wipes out almost all of your margin."],
    next: ["내 포지션 레버리지 몇 배야?", "What leverage is my position on?"],
  },
  {
    id: "margin",
    match: /증거금|margin|담보/,
    words: [["증거금"], ["margin"]],
    term: ["증거금", "Margin"],
    short: ["레버리지 거래를 열 때 맡겨 두는 내 돈이에요. 더 넣으면 청산가가 멀어져요.", "Your own money posted to open a leveraged trade. Adding more moves liquidation further away."],
    next: ["증거금 200 USDC 넣으면 청산가는?", "If I add 200 USDC margin, where is liquidation?"],
  },
  {
    id: "mark",
    match: /표시가격|마크가격|markprice|whatisthemark/,
    words: [["표시가격"], ["mark price"]],
    term: ["표시가격", "Mark price"],
    short: ["거래소가 청산을 판단할 때 쓰는 가격이에요. 순간적으로 튀는 체결가 대신 여러 거래소 가격을 섞어 만들어요.", "The price the exchange uses to decide liquidation, blended from several venues so one odd trade does not trigger it."],
    next: ["지금 표시가격이랑 청산가 차이는?", "How far is the mark price from liquidation now?"],
  },
  {
    id: "slippage",
    match: /슬리피지|slippage/,
    words: [["슬리피지"], ["slippage"]],
    term: ["슬리피지", "Slippage"],
    short: ["주문을 낸 순간의 가격과 실제로 체결된 가격의 차이예요.", "The gap between the price when you ordered and the price you actually got."],
  },
  {
    id: "stablecoin",
    match: /스테이블|stablecoin|usdc가뭐|usdt가뭐|whatisusdc|whatisusdt/,
    words: [["스테이블코인"], ["stablecoin", "stablecoins"]],
    term: ["스테이블코인", "Stablecoin"],
    short: ["1개가 1달러 근처에 머물도록 만든 코인이에요.", "A coin built to stay near one dollar."],
  },
  {
    id: "longshort",
    match: /롱이뭐|숏이뭐|롱숏|공매도|whatisalong|whatisashort|longvsshort|goinglong|goingshort/,
    words: [[], []],
    term: ["롱과 숏", "Long and short"],
    short: ["롱은 오르면 버는 쪽, 숏은 내리면 버는 쪽이에요.", "A long profits when the price rises, a short when it falls."],
  },
  {
    id: "gas",
    match: /가스비|가스|gasfee|whatisgas|네트워크수수료/,
    words: [["가스비", "네트워크 수수료"], ["gas fee", "network fee", "gas"]],
    term: ["가스비", "Gas"],
    short: ["체인에 거래를 기록해 달라고 네트워크에 내는 수수료예요.", "The fee you pay the network to record a transaction on-chain."],
  },
  {
    id: "vault",
    match: /금고가뭐|금고는뭐|금고란|whatisthevault|whatisavault|howdoesthevault/,
    words: [[], []],
    term: ["금고", "Vault"],
    short: ["한도와 규칙을 넘는 요청을 거절하는, BNB Chain 위의 내 컨트랙트예요.", "Your own contract on BNB Chain that refuses anything beyond your limits and rules."],
    next: ["금고 상태 알려줘", "What is the vault status?"],
  },
  {
    id: "allowance",
    match: /토큰권한|무제한권한|approve가뭐|allowance|tokenapproval|unlimitedapproval/,
    words: [["토큰 권한", "무제한 권한"], ["token permission", "allowance", "unlimited permission"]],
    term: ["토큰 권한", "Token permission"],
    short: ["사이트가 내 지갑의 특정 토큰을 꺼내 갈 수 있게 허락해 둔 거예요.", "Permission you gave a site to pull a specific token out of your wallet."],
    next: ["열려 있는 토큰 권한 있어?", "Do I have any open token permissions?"],
  },
  {
    id: "cpi",
    match: /cpi가|cpi는|물가지수|소비자물가|whatiscpi|consumerprice/,
    words: [["소비자물가지수", "물가 발표", "CPI"], ["CPI", "inflation release", "consumer prices"]],
    term: ["소비자물가지수 (CPI)", "CPI"],
    short: ["사람들이 사는 물건과 서비스 값이 1년 전보다 얼마나 올랐는지 보는 숫자예요.", "A number showing how much everyday prices rose from a year ago."],
    next: ["발표 10분 전에 알려줘", "Remind me 10 minutes before"],
  },
  {
    id: "fomc",
    match: /fomc|연준|금리결정|whatisthefed|federalreserve/,
    words: [["FOMC", "금리 결정"], ["FOMC", "rate decision"]],
    term: ["FOMC", "FOMC"],
    short: ["미국 중앙은행이 금리를 정하는 회의예요.", "The meeting where the US central bank sets interest rates."],
    next: ["발표 30분 전에 알려줘", "Remind me 30 minutes before"],
  },
  {
    id: "stoploss",
    match: /손절이뭐|손절가|스탑로스|stoploss|whatisastop/,
    words: [["손절"], ["stop-loss", "stop loss"]],
    term: ["손절", "Stop-loss"],
    short: ["손실이 정해둔 선을 넘으면 자동으로 정리되게 걸어두는 주문이에요.", "An order that closes the trade automatically once the loss passes a line you set."],
  },
];

/** Splits a sentence around glossary words. Each term is marked once; `seen` carries that across paragraphs. */
export function markTerms(text: string, lang: 0 | 1, seen: Set<string>): (string | { term: Term; word: string })[] {
  const out: (string | { term: Term; word: string })[] = [];
  let rest = text;
  for (let guard = 0; guard < 3 && rest; guard++) {
    let best: { at: number; word: string; term: Term } | null = null;
    const hay = rest.toLowerCase();
    for (const g of GLOSSARY) {
      if (seen.has(g.id)) continue;
      for (const w of g.words[lang]) {
        const at = hay.indexOf(w.toLowerCase());
        if (at < 0) continue;
        // English words must stand alone: "margin" should not light up inside "marginal".
        if (lang === 1 && (/[a-z]/i.test(rest[at - 1] ?? "") || /[a-z]/i.test(rest[at + w.length] ?? ""))) continue;
        if (!best || at < best.at || (at === best.at && w.length > best.word.length)) best = { at, word: rest.slice(at, at + w.length), term: g };
      }
    }
    if (!best) break;
    seen.add(best.term.id);
    if (best.at) out.push(rest.slice(0, best.at));
    out.push({ term: best.term, word: best.word });
    rest = rest.slice(best.at + best.word.length);
  }
  if (rest) out.push(rest);
  return out;
}

/** The term a question is asking about, if it is a "what is…" kind of question. */
export function findTerm(q: string): Term | null {
  return GLOSSARY.find((g) => g.match.test(q)) ?? null;
}
