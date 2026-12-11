import { TOKENS, liqPrice, pnl, type Position, type TokenId } from "./model";
import type { Store } from "./store";

/** Which prices move in a scenario: every coin together, or just one. */
export type Scope = "all" | TokenId;

export type Outcome = {
  before: number;
  after: number;
  delta: number;
  spotDelta: number;
  perpDelta: number;
  positions: {
    position: Position;
    liquidated: boolean;
    value: number;
    change: number;
    /** Move (in %) at which this position is liquidated. */
    liqAt: number;
    affected: boolean;
  }[];
};

export const moves = (scope: Scope, token: TokenId) => !TOKENS[token].stable && (scope === "all" || scope === token);

/** Coins the user is exposed to, most valuable first. */
export function exposure(s: Store): TokenId[] {
  const value = new Map<TokenId, number>();
  s.holdings.forEach((h) => {
    if (!TOKENS[h.token].stable) value.set(h.token, (value.get(h.token) ?? 0) + h.amount * s.price(h.token));
  });
  s.positions.forEach((p) => value.set(p.symbol, (value.get(p.symbol) ?? 0) + p.size * s.price(p.symbol)));
  return [...value.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

/** Reprice everything for a move of `pct` percent. A liquidated position loses its whole margin. */
export function simulate(s: Store, scope: Scope, pct: number): Outcome {
  const k = 1 + pct / 100;
  let spotBefore = 0;
  let spotAfter = 0;
  s.holdings.forEach((h) => {
    const v = h.amount * s.price(h.token);
    spotBefore += v;
    spotAfter += moves(scope, h.token) ? v * k : v;
  });
  let perpBefore = 0;
  let perpAfter = 0;
  const positions = s.positions.map((p) => {
    const mark = s.price(p.symbol);
    const affected = moves(scope, p.symbol);
    const next = affected ? mark * k : mark;
    const liq = liqPrice(p);
    const liquidated = p.side === "long" ? next <= liq : next >= liq;
    const now = p.margin + pnl(p, mark);
    const value = liquidated ? 0 : p.margin + pnl(p, next);
    perpBefore += now;
    perpAfter += value;
    return { position: p, liquidated, value, change: value - now, liqAt: (liq / mark - 1) * 100, affected };
  });
  const before = spotBefore + perpBefore;
  const after = spotAfter + perpAfter;
  return { before, after, delta: after - before, spotDelta: spotAfter - spotBefore, perpDelta: perpAfter - perpBefore, positions };
}
