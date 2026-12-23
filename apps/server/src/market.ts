import { fetchEvidence } from "@banns/agent/market";
import type { MarketLine } from "@banns/agent/brief";
import { tickers } from "./chat";

const COINS = ["BTC", "ETH"];

/** What the brief shows of the market. Public data, the same for everyone, so it is read at most once a minute. */
export function marketLines(fetcher: typeof fetch = fetch, now = Date.now) {
  let kept: { at: number; lines: Promise<MarketLine[]> } | undefined;
  const read = async (): Promise<MarketLine[]> => {
    const rows = await tickers(
      COINS.map((c) => c + "USDT"),
      fetcher,
      now,
    );
    return Promise.all(
      COINS.map(async (symbol) => {
        const row = rows.find((r) => r.symbol === symbol + "USDT")!;
        const day = await fetchEvidence(symbol + "USDT", "1d", fetcher, now).catch(() => undefined);
        return {
          symbol,
          price: row.price,
          changePct: row.changePct,
          day: day && { range: day.facts.range as "above", volumeVs20Average: day.facts.volumeVs20Average },
        };
      }),
    );
  };
  return () => {
    if (!kept || now() - kept.at > 60_000) kept = { at: now(), lines: read() };
    // Without the market the brief is still a brief.
    return kept.lines.catch(() => ((kept = undefined), []));
  };
}
