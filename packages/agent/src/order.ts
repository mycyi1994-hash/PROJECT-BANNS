/* No imports, so the app decodes on the device, where the wallet is. */
/**
 * One sentence, said or typed, to the five fields of an order. Fixed rules, never the model: a figure in an
 * order must be one the user said. Nothing here places an order. It fills a card the user reads and sends.
 */
export type Draft = { coin?: string; side?: "long" | "short"; usd?: number; leverage?: number; stop?: number };
export type Slot = "stop" | "usd" | "coin";

const NUM = String.raw`(?<![\d,.])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(k\b)?`;
const num = (m: RegExpMatchArray, at = 1) => Number(m[at].replace(/,/g, "")) * (m[at + 1] ? 1000 : 1);
const COINS: [RegExp, string][] = [
  [/비트\s?코인|비트(?!겟)|\bbtc/i, "BTC"],
  [/이더|\beth/i, "ETH"],
  [/솔라나|솔(?!직)|\bsol\b/i, "SOL"],
  [/비앤비|바이낸스\s?코인|\bbnb/i, "BNB"],
];
const LONG = /롱|매수|\blong\b|\bbuy\b/i,
  SHORT = /숏|공매도|매도|\bshort\b|\bsell\b/i;
/** Deciding, not wondering: "칠까?" is a question for Banns, "칠게" is an order. */
const GOING =
  /넣어|넣을게|넣자|들어가자|들어갈게|들어간다|가자|갈게|간다|쳐\s?줘|칠게|치자|친다|치고\s?싶|잡아|잡을게|잡는다|타자|탈게|주문|진입할게|진입한다|하고\s?싶|\b(?:open|enter|go|place|put)\b/i;
/** Telling what already happened is not an order. */
const DONE = /었어|았어|했어|쳤어|샀어|팔았|들어갔|넣었|잡았|탔어|\b(?:went|bought|sold|opened|entered)\b/i;
const STOP_AFTER = new RegExp(
  NUM +
    String.raw`\s*(?:불|달러)?\s*(?:이|가|을|를|에서|에|선)?\s*(?:밑으로|아래로|위로|밑|아래|위)?\s*(?:깨지면|깨지|내려오면|내려가면|떨어지면|이탈|넘으면|넘어가면|올라가면|오르면|뚫리면|뚫으면|손절|틀린|틀렸)`,
  "i",
);
const STOP_BEFORE = new RegExp(
  String.raw`(?:손절|스탑|스톱|\bstop(?:\s?loss)?\b|\bsl\b)\s*(?:은|는|가|을|를|:|at|@)?\s*` + NUM,
  "i",
);
const LEVERAGE = /(?<![\d,.])(\d{1,3})\s*(?:배|x\b)|레버(?:리지)?\s*(\d{1,3})/i;
const USD_AFTER = new RegExp(NUM + String.raw`\s*(?:불|달러|usdt?\b|dollars?\b|bucks\b)`, "i"),
  USD_BEFORE = new RegExp(String.raw`\$\s*` + NUM, "i");
const BARE = new RegExp(NUM, "i");

/** The fields a sentence names, whatever kind of sentence it is. */
function fields(text: string): Draft {
  const d: Draft = {};
  let rest = text;
  const take = (re: RegExp, set: (m: RegExpMatchArray) => void) => {
    const m = rest.match(re);
    if (m) {
      set(m);
      rest = rest.replace(m[0], " ");
    }
  };
  d.coin = COINS.find(([re]) => re.test(text))?.[1];
  d.side =
    SHORT.test(text) && !LONG.test(text.replace(/매도|공매도/g, "")) ? "short" : LONG.test(text) ? "long" : undefined;
  take(STOP_BEFORE, (m) => (d.stop = num(m)));
  if (d.stop === undefined) take(STOP_AFTER, (m) => (d.stop = num(m)));
  take(LEVERAGE, (m) => (d.leverage = Number(m[1] ?? m[2])));
  take(USD_BEFORE, (m) => (d.usd = num(m)));
  if (d.usd === undefined) take(USD_AFTER, (m) => (d.usd = num(m)));
  for (const k of Object.keys(d) as (keyof Draft)[]) if (d[k] === undefined) delete d[k];
  return d;
}

/** The order a sentence asks for, or nothing when it is not asking for one. */
export function orderAsk(text: string): Draft | undefined {
  if (text.length > 140 || DONE.test(text)) return undefined;
  const d = fields(text);
  if (!d.side) return undefined;
  const figures = d.usd !== undefined || d.leverage !== undefined || d.stop !== undefined;
  return figures || GOING.test(text) ? d : undefined;
}

/** What is still to be asked. The price of being wrong comes first: no card without it. */
export const next = (d: Draft): Slot | undefined =>
  d.stop === undefined ? "stop" : d.usd === undefined ? "usd" : d.coin === undefined ? "coin" : undefined;

/** An answer to the question about `slot`: a bare figure is enough. Nothing when the sentence holds no answer. */
export function fill(d: Draft, text: string, slot: Slot): Draft | undefined {
  const said = fields(text);
  const bare = text.match(BARE);
  if (slot === "stop" && said.stop === undefined && said.usd === undefined && said.leverage === undefined && bare)
    said.stop = num(bare);
  if (slot === "usd" && said.usd === undefined && said.stop === undefined && said.leverage === undefined && bare)
    said.usd = num(bare);
  if (said[slot] === undefined) return undefined;
  return { ...d, ...said };
}

export function question(slot: Slot, d: Draft, lang: "ko" | "en") {
  const ko = lang === "ko";
  if (slot === "stop")
    return d.side === "short"
      ? ko
        ? "어디까지 오르면 틀린 거예요?"
        : "How high before you are wrong?"
      : ko
        ? "어디까지 내려오면 틀린 거예요?"
        : "How low before you are wrong?";
  if (slot === "usd") return ko ? "얼마 넣을 거예요?" : "How much are you putting in?";
  return ko ? "어떤 코인이에요?" : "Which coin?";
}
