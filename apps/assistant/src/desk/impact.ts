import { estimate } from "./bsc";
type Reserves = Parameters<typeof estimate>[0];
// Use only a pair explicitly denominated in WBNB. Dates, block heights and
// amounts with a different unit must never be interpreted as sell sizes.
export function compareTopic(pool: Reserves, topic: string) {
  const values = Array.from(
    topic.matchAll(/(?<![\w.,+\-])(\d{1,7}(?:\.\d{1,8})?)\s*WBNB(?![A-Za-z0-9])/gi),
    (m) => m[1],
  );
  if (values.length !== 2 || Number(values[0]) === Number(values[1])) return;
  const rows = values.map((size) => {
    const quote = estimate(pool, size);
    return quote && { size, impact: quote.impact, avg: quote.out / Number(size), out: quote.out };
  });
  const [a, b] = rows;
  if (!a || !b) return;
  return { a, b, delta: b.impact - a.impact, avgChange: b.avg - a.avg };
}
