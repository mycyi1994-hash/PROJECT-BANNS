/**
 * Trading habits from the user's own fills. Fixed rules over closed trades, never the model: each habit
 * carries the counts it rests on, so the assistant can say them on a call or in a brief and the number
 * rule can check them. Nothing here judges a single trade or tells the user what to do next.
 * No imports, so the demo app can use the same rules on its sample journal.
 */
export type Fill = {
  symbol: string;
  side: "BUY" | "SELL";
  price: number;
  qty: number;
  /** As the exchange reports it for this fill (only a closing fill has one). */
  realizedPnl: number;
  /** In the quote asset. */
  commission: number;
  time: number;
  /** The exchange's fill id, to drop the same fill read twice across pages. */
  id?: number;
};
export type ClosedTrade = {
  symbol: string;
  side: "long" | "short";
  openedAt: number;
  closedAt: number;
  entry: number;
  exit: number;
  size: number;
  /** After fees. */
  pnl: number;
};
export type HabitId = "revenge" | "size_after_loss" | "late_night" | "held_losers";
export type Habit = { id: HabitId; evidence: Record<string, number>; text: { ko: string; en: string } };
export type HabitReport = {
  trades: number;
  wins: number;
  winRatePct: number;
  net: number;
  habits: Habit[];
  /** The latest closed trades, newest first, with times already written. */
  recent: { symbol: string; side: "long" | "short"; opened: string; holdMinutes: number; pnl: number }[];
};

const MIN = 60000;
/** Fewer closed trades than this and no habit is claimed. */
export const MIN_TRADES = 5;
const REVENGE_MINUTES = 30;
const SIZE_FACTOR = 1.5;
const EPS = 1e-9;

const round2 = (n: number) => Math.round(n * 100) / 100;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const kstHour = (at: number) => new Date(at + 9 * 3600000).getUTCHours();
/** "12-14 03:12 KST". */
export const kstStamp = (at: number) =>
  new Date(at + 9 * 3600000).toISOString().slice(5, 16).replace("T", " ") + " KST";

/**
 * Fills to closed trades, one-way mode: a trade opens when the position leaves zero and closes when it
 * returns to zero. A fill that flips the position closes one trade and opens the next with the rest.
 * A position still open at the end is not a trade yet.
 *
 * A position opened before the first fill read is left out. With `held` (the signed position size per
 * symbol at the end of the fills, from the exchange), the position at the start is known exactly:
 * held minus every fill. That position is followed through adds and partial closes and never reported;
 * a fill that flips it opens a real trade with the rest. Without `held`, a guess: while flat, a fill
 * carrying realized profit or loss closes something opened earlier, so it and every closing fill after it
 * are skipped until a fill opens a new position. That guess misreads a close at exactly break-even and an
 * add to the earlier position, which is why the server always passes `held`.
 */
export function roundTrips(fills: Fill[], held?: Record<string, number>): ClosedTrade[] {
  const out: ClosedTrade[] = [];
  const bySymbol = new Map<string, Fill[]>();
  for (const f of fills) {
    if (!(f.qty > 0) || !(f.price > 0) || !Number.isFinite(f.time)) continue;
    bySymbol.set(f.symbol, [...(bySymbol.get(f.symbol) ?? []), f]);
  }
  for (const [symbol, list] of bySymbol) {
    list.sort((a, b) => a.time - b.time);
    type Open = {
      side: "long" | "short";
      at: number;
      qty: number;
      cost: number;
      closed: number;
      exitCost: number;
      pnl: number;
      /** Opened before the window: followed, never reported. */
      pre?: boolean;
    };
    let pos = 0;
    const st: { open: Open | null } = { open: null };
    const known = held && Number.isFinite(held[symbol]) ? held[symbol] : undefined;
    // With the held size, the position at the window's start; without it, the realized-P&L guess below.
    let before = known === undefined;
    if (known !== undefined) {
      const start = known - list.reduce((n, f) => n + (f.side === "BUY" ? f.qty : -f.qty), 0);
      if (Math.abs(start) > EPS) {
        pos = start;
        st.open = {
          side: start > 0 ? "long" : "short",
          at: 0,
          qty: Math.abs(start),
          cost: 0,
          closed: 0,
          exitCost: 0,
          pnl: 0,
          pre: true,
        };
      }
    }
    for (const f of list) {
      const signed = f.side === "BUY" ? f.qty : -f.qty;
      if (before) {
        if (Math.abs(f.realizedPnl) > EPS) continue;
        before = false;
      }
      const start = (qty: number, fee: number) => {
        st.open = {
          side: signed > 0 ? "long" : "short",
          at: f.time,
          qty,
          cost: qty * f.price,
          closed: 0,
          exitCost: 0,
          pnl: -fee,
        };
        pos = signed > 0 ? qty : -qty;
      };
      const o = st.open;
      if (!o || Math.abs(pos) < EPS) {
        start(f.qty, f.commission);
        continue;
      }
      if (Math.sign(signed) === Math.sign(pos)) {
        o.qty += f.qty;
        o.cost += f.qty * f.price;
        o.pnl -= f.commission;
        pos += signed;
        continue;
      }
      const closing = Math.min(f.qty, Math.abs(pos));
      const share = closing / f.qty;
      o.closed += closing;
      o.exitCost += closing * f.price;
      o.pnl += f.realizedPnl - f.commission * share;
      pos += signed;
      if (Math.abs(pos) < EPS || Math.sign(pos) === Math.sign(signed)) {
        if (!o.pre)
          out.push({
            symbol,
            side: o.side,
            openedAt: o.at,
            closedAt: f.time,
            entry: o.cost / o.qty,
            exit: o.exitCost / o.closed,
            size: o.qty,
            pnl: round2(o.pnl),
          });
        st.open = null;
        const rest = f.qty - closing;
        if (rest > EPS) start(rest, f.commission * (1 - share));
        else pos = 0;
      }
    }
  }
  return out.sort((a, b) => a.openedAt - b.openedAt);
}

/** The habits the user's closed trades show, strongest first. */
export function habits(input: ClosedTrade[]): HabitReport {
  const trades = [...input].sort((a, b) => a.openedAt - b.openedAt);
  const wins = trades.filter((t) => t.pnl > 0).length;
  const report: HabitReport = {
    trades: trades.length,
    wins,
    winRatePct: trades.length ? Math.round((wins / trades.length) * 100) : 0,
    net: round2(trades.reduce((s, t) => s + t.pnl, 0)),
    habits: [],
    recent: [...trades]
      .sort((a, b) => b.closedAt - a.closedAt)
      .slice(0, 5)
      .map((t) => ({
        symbol: t.symbol,
        side: t.side,
        opened: kstStamp(t.openedAt),
        holdMinutes: Math.round((t.closedAt - t.openedAt) / MIN),
        pnl: round2(t.pnl),
      })),
  };
  if (trades.length < MIN_TRADES) return report;

  // The trade the user closed last before each entry.
  const before = (t: ClosedTrade) =>
    trades.filter((x) => x !== t && x.closedAt <= t.openedAt).sort((a, b) => b.closedAt - a.closedAt)[0];
  const afterLoss = trades.filter((t) => {
    const p = before(t);
    return p && p.pnl < 0;
  });

  const revenge = afterLoss.filter((t) => t.openedAt - before(t)!.closedAt <= REVENGE_MINUTES * MIN);
  const revengeLost = revenge.filter((t) => t.pnl < 0).length;
  if (revenge.length >= 2 && revengeLost * 2 >= revenge.length)
    report.habits.push({
      id: "revenge",
      evidence: { entries: revenge.length, lost: revengeLost, minutes: REVENGE_MINUTES },
      text: {
        ko:
          revengeLost === revenge.length
            ? `손실 직후 ${REVENGE_MINUTES}분 안에 다시 들어간 매매 ${revenge.length}건이 모두 또 손실이었어요.`
            : `손실 직후 ${REVENGE_MINUTES}분 안에 다시 들어간 매매 ${revenge.length}건 중 ${revengeLost}건이 또 손실이었어요.`,
        en:
          revengeLost === revenge.length
            ? `${revenge.length === 2 ? "Both" : "All " + revenge.length} trades you opened within ${REVENGE_MINUTES} minutes of a loss also lost.`
            : `${revengeLost} of the ${revenge.length} trades you opened within ${REVENGE_MINUTES} minutes of a loss also lost.`,
      },
    });

  const notional = (t: ClosedTrade) => t.entry * t.size;
  const usual = median(trades.map(notional));
  const bigger = afterLoss.filter((t) => notional(t) >= usual * SIZE_FACTOR);
  if (bigger.length >= 2)
    report.habits.push({
      id: "size_after_loss",
      evidence: { entries: bigger.length, factor: SIZE_FACTOR, lost: bigger.filter((t) => t.pnl < 0).length },
      text: {
        ko: `손실 다음 매매에서 평소보다 ${SIZE_FACTOR}배 넘게 크게 들어간 게 ${bigger.length}번이에요.`,
        en: `${bigger.length} times you went in more than ${SIZE_FACTOR} times your usual size right after a loss.`,
      },
    });

  const night = trades.filter((t) => kstHour(t.openedAt) < 6);
  const day = trades.filter((t) => kstHour(t.openedAt) >= 6);
  const rate = (xs: ClosedTrade[]) =>
    xs.length ? Math.round((xs.filter((t) => t.pnl > 0).length / xs.length) * 100) : 0;
  const nightNet = round2(night.reduce((s, t) => s + t.pnl, 0));
  if (night.length >= 3 && day.length >= 3 && rate(night) <= rate(day) - 20 && nightNet < 0)
    report.habits.push({
      id: "late_night",
      evidence: { entries: night.length, winRatePct: rate(night), otherWinRatePct: rate(day), net: nightNet },
      text: {
        ko: `새벽 0시에서 6시 사이에 들어간 ${night.length}건은 승률 ${rate(night)}%, 나머지 시간은 ${rate(day)}%예요.`,
        en: `The ${night.length} trades you opened between midnight and 6 a.m. won ${rate(night)}% of the time, against ${rate(day)}% at other hours.`,
      },
    });

  const hold = (t: ClosedTrade) => (t.closedAt - t.openedAt) / MIN;
  const losers = trades.filter((t) => t.pnl < 0).map(hold);
  const winners = trades.filter((t) => t.pnl > 0).map(hold);
  if (losers.length >= 3 && winners.length >= 3 && median(losers) >= 2 * median(winners) && median(winners) > 0) {
    const a = Math.round(median(losers)),
      b = Math.round(median(winners));
    report.habits.push({
      id: "held_losers",
      evidence: { losingMinutes: a, winningMinutes: b },
      text: {
        ko: `손실 난 매매는 보통 ${a}분, 수익 난 매매는 ${b}분 들고 있었어요. 손실을 더 오래 버티는 편이에요.`,
        en: `You usually held losing trades for ${a} minutes and winning ones for ${b}. Losers stay open longer.`,
      },
    });
  }
  return report;
}
