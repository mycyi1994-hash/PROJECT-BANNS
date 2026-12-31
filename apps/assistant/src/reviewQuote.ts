import { estimate, type Pool } from "./desk/bsc";
import { locale, t } from "./i18n";

export type ReviewSource = { pool: Pool; size: string };

// The attached pool calculator only models WBNB → USDT. Do not attach or
// present that estimate as the cost of buying WBNB, even for a mixed request.
export function isBuyRequest(question: string): boolean {
  return /매수|구매|매입|사려면|사면|사고\s*싶|살\s*때|사는\s*데|\b(?:buy|buys|buying|purchase|purchasing)\b/i.test(
    question,
  );
}

// A block height, date or USDT figure in the question is never a sell amount.
// Keep explicitly invalid quantities for estimate() to reject instead of
// silently replacing a user's request with a valid amount from the desk.
export function sellSizes(question: string): string[] {
  const sizes = Array.from(
    question.matchAll(/(?<![\w.,#+−-])([+−-]?(?:\d[\d.,]*|\.\d+))\s*WBNB(?![a-zA-Z0-9])/gi),
    (match) => match[1],
  );
  if (!sizes.length) {
    for (const match of question.matchAll(/\bWBNB\s+([+−-]?\d[\d.,]*\d|[+−-]?\d)(?![\d.,])/gi))
      sizes.push(match[1]);
  }
  return sizes.map((s) => (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replaceAll(",", "") : s));
}

const amount = (n: number, digits = 4) =>
  n > 0 && n < 1e-8
    ? "<0.00000001"
    : n.toLocaleString(locale(), {
        maximumFractionDigits: Math.abs(n) < 0.01 ? 8 : digits,
      });

// A deterministic, read-only answer based solely on the attached pool.
// Use the desk's integer AMM calculation for each independent sell scenario.
export function reviewQuote(question: string, { pool, size }: ReviewSource): string {
  if (isBuyRequest(question))
    return t(
      "현재 모의 계산은 WBNB를 매도해 USDT를 받는 경우만 지원합니다. 매수 비용은 계산할 수 없습니다.",
      "This simulation only supports selling WBNB for USDT. It cannot estimate the cost of buying WBNB.",
    );
  const requested = sellSizes(question);
  const values = requested.length ? requested : [size];
  if (values.length > 2)
    return t(
      "한 번에 최대 두 수량을 비교할 수 있습니다. 각 수량 뒤에 WBNB를 붙여 주세요.",
      "Compare up to two sizes at a time. Include WBNB after each amount.",
    );
  const lines: string[] = [];
  if (!requested.length)
    lines.push(
      t(
        `매도 수량을 지정하지 않아 첨부한 ${size} WBNB로 계산했습니다.`,
        `No WBNB amount was specified. Using the attached size of ${size} WBNB.`,
      ),
    );
  for (const value of values) {
    const q = estimate(pool, value);
    if (!q)
      return t(
        "WBNB 수량을 확인해 주세요. 0보다 크고 정수 7자리, 소수 8자리 이내여야 합니다.",
        "Check the WBNB amount. Use a positive size up to 7 whole digits and 8 decimals.",
      );
    const difference = q.spot * Number(value) - q.out;
    const rate = q.out / Number(value);
    lines.push(
      t(
        `${value} WBNB 매도 시 예상 수령액은 ${amount(q.out)} USDT입니다. 현물가 환산액보다 ${amount(difference)} USDT 적습니다.`,
        `Selling ${value} WBNB would return about ${amount(q.out)} USDT, ${amount(difference)} USDT less than at spot.`,
      ),
    );
    lines.push(
      t(
        `평균 단가 ${amount(rate, 5)} USDT · 가격 영향 ${amount(q.impact, 6)}%`,
        `Average price ${amount(rate, 5)} USDT · Price impact ${amount(q.impact, 6)}%`,
      ),
    );
  }
  lines.push(
    t(
      `모의 계산 · BSC #${pool.block} 기준. 수령액에 수수료 0.25%를 반영했고 가스비는 제외했습니다. 주문은 실행되지 않습니다.`,
      `Simulation at BSC #${pool.block}. Output includes a 0.25% fee and excludes gas. No order is placed.`,
    ),
  );
  return lines.join("\n");
}
