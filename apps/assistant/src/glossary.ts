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
  points: Bi[];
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
    points: [
      ["맡겨둔 증거금이 손실을 못 버티는 가격이 청산가예요", "The liquidation price is where your margin can no longer cover the loss"],
      ["레버리지가 높을수록 청산가가 지금 가격에 가까워요", "The higher the leverage, the closer that price sits to the current one"],
      ["증거금을 더 넣거나 포지션을 줄이면 청산가가 멀어져요", "Adding margin or reducing the position pushes it further away"],
    ],
    next: ["ETH 롱 청산 위험 알려줘", "How close is my ETH long to liquidation?"],
  },
  {
    id: "funding",
    match: /펀딩|funding/,
    words: [["펀딩비", "펀딩"], ["funding rate", "funding"]],
    term: ["펀딩비", "Funding"],
    short: ["선물 가격이 현물 가격에서 멀어지지 않게, 롱과 숏이 정해진 시간마다 주고받는 돈이에요.", "A payment longs and shorts exchange on a schedule, so the futures price stays near the spot price."],
    points: [
      ["롱이 많으면 롱이 숏에게 내요. 반대면 숏이 내요", "When longs dominate, longs pay shorts. When shorts dominate, shorts pay"],
      ["보통 8시간마다 한 번 정산돼요", "It usually settles every 8 hours"],
      ["오래 들고 있을수록 쌓여서 수익을 깎아요", "The longer you hold, the more it adds up against your profit"],
    ],
    next: ["수수료 얼마 냈어", "How much did I pay in fees?"],
  },
  {
    id: "leverage",
    match: /레버리지|leverage|몇배/,
    words: [["레버리지"], ["leverage"]],
    term: ["레버리지", "Leverage"],
    short: ["내 돈보다 큰 금액으로 거래하는 거예요. 10배면 100 USDC로 1,000 USDC어치를 움직여요.", "Trading a larger amount than you put in. At 10×, 100 USDC controls 1,000 USDC."],
    points: [
      ["수익도 손실도 같은 배수로 커져요", "Gains and losses grow by the same multiple"],
      ["10배면 가격이 약 10% 반대로 가면 증거금이 전부 사라져요", "At 10×, a move of about 10% against you wipes out the margin"],
      ["규칙으로 상한을 걸어두면 흥분한 순간에도 못 넘어요", "A leverage cap in the vault holds even when you are tilted"],
    ],
    next: ["레버리지는 5배까지만", "Cap leverage at 5x"],
  },
  {
    id: "margin",
    match: /증거금|margin|담보/,
    words: [["증거금"], ["margin"]],
    term: ["증거금", "Margin"],
    short: ["레버리지 거래를 열 때 맡겨두는 내 돈이에요. 손실은 여기서 먼저 빠져요.", "Your own money posted to open a leveraged trade. Losses come out of it first."],
    points: [
      ["증거금이 바닥나는 가격이 청산가예요", "The price where it runs out is your liquidation price"],
      ["더 넣으면 청산가가 멀어지지만, 묶이는 돈도 늘어요", "Adding more moves liquidation away but ties up more money"],
    ],
    next: ["증거금 200 USDC 넣어서 청산가 낮춰줘", "Add 200 USDC margin to lower my liquidation price"],
  },
  {
    id: "slippage",
    match: /슬리피지|slippage/,
    words: [["슬리피지"], ["slippage"]],
    term: ["슬리피지", "Slippage"],
    short: ["주문을 낸 순간의 가격과 실제로 체결된 가격의 차이예요.", "The gap between the price when you ordered and the price you actually got."],
    points: [
      ["거래량이 적은 코인이나 큰 주문일수록 커져요", "It grows with thin markets and large orders"],
      ["허용 범위를 넘으면 스왑이 취소되게 해둘 수 있어요", "You can make a swap cancel when it goes past a tolerance"],
    ],
  },
  {
    id: "stablecoin",
    match: /스테이블|stablecoin|usdc가뭐|usdt가뭐|whatisusdc|whatisusdt/,
    words: [["스테이블코인"], ["stablecoin", "stablecoins"]],
    term: ["스테이블코인", "Stablecoin"],
    short: ["1개가 1달러 근처에 머물도록 만든 코인이에요. USDC와 USDT가 대표적이에요.", "A coin built to stay near one dollar. USDC and USDT are the common ones."],
    points: [
      ["가격이 흔들리지 않아서 거래의 기준 돈으로 써요", "It barely moves, so it works as the base money for trading"],
      ["발행사가 맡아둔 달러 자산이 가치를 받쳐줘요", "Dollar assets held by the issuer back its value"],
    ],
  },
  {
    id: "longshort",
    match: /롱이뭐|숏이뭐|롱숏|공매도|whatisalong|whatisashort|longvsshort|goinglong|goingshort/,
    words: [[], []],
    term: ["롱과 숏", "Long and short"],
    short: ["롱은 오르면 버는 쪽, 숏은 내리면 버는 쪽이에요.", "A long profits when the price rises. A short profits when it falls."],
    points: [
      ["롱은 사두는 것과 비슷하지만 빌린 돈이 섞일 수 있어요", "A long is like buying, but often with borrowed money on top"],
      ["숏은 먼저 팔고 나중에 싸게 되사는 구조예요", "A short sells first and buys back later, hopefully lower"],
      ["둘 다 반대로 가면 청산될 수 있어요", "Either can be liquidated when the price goes the other way"],
    ],
  },
  {
    id: "gas",
    match: /가스비|가스|gasfee|whatisgas|네트워크수수료/,
    words: [["가스비", "네트워크 수수료"], ["gas fee", "network fee", "gas"]],
    term: ["가스비", "Gas"],
    short: ["체인에 거래를 기록해 달라고 네트워크에 내는 수수료예요.", "The fee you pay the network to record a transaction on-chain."],
    points: [
      ["BNB Chain에서는 보통 몇 센트예요", "On BNB Chain it is usually a few cents"],
      ["거래가 실패해도 시도한 만큼은 나가요", "A failed transaction still costs the attempt"],
    ],
  },
  {
    id: "vault",
    match: /금고가뭐|금고는뭐|금고란|whatisthevault|whatisavault|howdoesthevault/,
    words: [[], []],
    term: ["금고", "Vault"],
    short: ["BNB Chain 위에 있는 내 컨트랙트예요. 정해둔 한도와 규칙을 넘는 요청은 AI가 보내도 거절해요.", "Your own contract on BNB Chain. It refuses anything beyond the limits and rules you set, even when the AI asks."],
    points: [
      ["AI는 부탁만 할 수 있고, 허락은 금고가 해요", "The AI can only ask. The vault decides"],
      ["규칙을 바꿀 수 있는 건 내 기기의 키뿐이에요", "Only your device key can change the rules"],
      ["거절한 요청도 전부 기록에 남아요", "Every refusal is written to the log too"],
    ],
    next: ["금고 상태 알려줘", "What is the vault status?"],
  },
  {
    id: "allowance",
    match: /토큰권한|무제한권한|approve가뭐|allowance|tokenapproval|unlimitedapproval/,
    words: [["토큰 권한", "무제한 권한"], ["token permission", "allowance", "unlimited permission"]],
    term: ["토큰 권한", "Token permission"],
    short: ["사이트가 내 지갑의 특정 토큰을 꺼내 갈 수 있게 허락해 둔 거예요.", "Permission you gave a site to pull a specific token out of your wallet."],
    points: [
      ["무제한으로 열어두면 사이트가 털렸을 때 내 잔고도 위험해요", "Left unlimited, a hacked site puts your whole balance at risk"],
      ["쓰지 않는 권한은 닫아도 지갑 속 돈은 그대로예요", "Closing an unused one does not touch the money in your wallet"],
    ],
    next: ["열려 있는 무제한 토큰 권한 회수해줘", "Revoke the open unlimited token permission"],
  },
  {
    id: "cpi",
    match: /cpi가|cpi는|물가지수|소비자물가|whatiscpi|consumerprice/,
    words: [["소비자물가지수", "물가 발표", "CPI"], ["CPI", "inflation release", "consumer prices"]],
    term: ["소비자물가지수 (CPI)", "CPI"],
    short: ["사람들이 사는 물건과 서비스 값이 1년 전보다 얼마나 올랐는지 보는 숫자예요.", "A number showing how much everyday prices rose from a year ago."],
    points: [
      ["예상보다 높으면 금리 인하가 늦어질 수 있어서 시장이 내리기 쉬워요", "A higher number than expected can delay rate cuts, which tends to hurt markets"],
      ["예상보다 낮으면 반대로 움직이기 쉬워요", "A lower number tends to do the opposite"],
      ["발표 직후 몇 분이 가장 크게 흔들려요", "The first minutes after the release move the most"],
    ],
    next: ["발표 10분 전에 알려줘", "Remind me 10 minutes before"],
  },
  {
    id: "fomc",
    match: /fomc|연준|금리결정|whatisthefed|federalreserve/,
    words: [["FOMC", "금리 결정"], ["FOMC", "rate decision"]],
    term: ["FOMC", "FOMC"],
    short: ["미국 중앙은행이 금리를 정하는 회의예요. 1년에 여덟 번 열려요.", "The meeting where the US central bank sets interest rates. It happens eight times a year."],
    points: [
      ["금리를 내리면 돈이 풀려서 주식과 코인에 보통 좋아요", "Cuts loosen money, which usually helps stocks and crypto"],
      ["결정만큼 회의 뒤 발언이 시장을 움직여요", "The remarks after the meeting move markets as much as the decision"],
    ],
    next: ["발표 30분 전에 알려줘", "Remind me 30 minutes before"],
  },
  {
    id: "stoploss",
    match: /손절이뭐|손절가|스탑로스|stoploss|whatisastop/,
    words: [["손절"], ["stop-loss", "stop loss"]],
    term: ["손절", "Stop-loss"],
    short: ["손실이 정해둔 선을 넘으면 자동으로 정리되게 걸어두는 주문이에요.", "An order that closes the trade automatically once the loss passes a line you set."],
    points: [
      ["들어가기 전에 정해야 지켜져요", "It only holds if you set it before entering"],
      ["너무 가깝게 걸면 작은 흔들림에도 정리돼요", "Set too tight, normal noise takes you out"],
    ],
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
