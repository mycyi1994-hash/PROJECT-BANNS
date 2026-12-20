import { TOKENS, liqPrice, pnl, type Position, type TokenId } from "./model";
import type { Store } from "./store";

export const positionQuestions = {
  margin: ["증거금 200 USDC를 더 넣으면 예상 청산가는?", "If I add 200 USDC of margin, how does my liquidation price change?"],
  half: ["절반을 정리한다고 가정하면 예상 손익은?", "How much would I gain or lose if I close half?"],
  full: ["전부 정리한다고 가정하면 예상 손익은?", "How much would I gain or lose if I close my position?"],
} as const;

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
