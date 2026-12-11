import { useApp } from "./app-context";
import { IconChevronRight } from "./icons";
import { num, pct, t, tx, usd } from "./i18n";
import { TOKENS, liqDistance, liqPrice, pnl, type Position, type TokenId } from "./model";
import { useStore } from "./store";
import { AreaChart, Logo, Meter, TokenIcon, useCountUp } from "./ui";

export const TOKEN_COLOR: Record<TokenId | "PERP", string> = {
  BTC: "#f7931a",
  ETH: "#7b8cf5",
  BNB: "#f0b90b",
  USDC: "#2775ca",
  USDT: "#26a17b",
  SOL: "#9945ff",
  PERP: "#181a20",
};

export function useAllocation() {
  const s = useStore();
  const byToken = new Map<TokenId, number>();
  s.holdings.forEach((h) => byToken.set(h.token, (byToken.get(h.token) ?? 0) + h.amount * s.price(h.token)));
  const parts: { key: string; label: string; value: number; color: string }[] = [...byToken.entries()]
    .map(([token, value]) => ({ key: token, label: token, value, color: TOKEN_COLOR[token] }))
    .filter((p) => p.value > 0.5)
    .sort((a, b) => b.value - a.value);
  const perp = s.positions.reduce((a, p) => a + p.margin + pnl(p, s.price(p.symbol)), 0);
  if (perp > 0.5) parts.push({ key: "PERP", label: t("선물 증거금", "Futures margin"), value: perp, color: "var(--ink)" });
  return parts;
}

export function AllocationBar({ parts }: { parts: { key: string; value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div className="alloc" aria-hidden="true">
      {parts.map((p) => (
        <i key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
      ))}
    </div>
  );
}

export function Change({ value, suffix }: { value: number; suffix?: string }) {
  return (
    <span className={`chg ${value >= 0 ? "up" : "down"}`}>
      {value >= 0 ? "▲" : "▼"} {Math.abs(value).toFixed(1)}%{suffix ? ` ${suffix}` : ""}
    </span>
  );
}

export function PortfolioCard({ compact }: { compact?: boolean }) {
  const s = useStore();
  const { go } = useApp();
  const parts = useAllocation();
  const total = useCountUp(s.total);
  return (
    <button className="card pf-card" onClick={() => go("portfolio")}>
      <div className="pf-top">
        <div>
          <small>{t("총자산", "Total balance")}</small>
          <b className="big-num">{usd(total, 0)}</b>
        </div>
        <span className={`delta ${s.dayChange.usd >= 0 ? "up" : "down"}`}>
          {s.dayChange.usd >= 0 ? "+" : "-"}${num(Math.abs(s.dayChange.usd))} · {pct(s.dayChange.pct)}
        </span>
      </div>
      <AllocationBar parts={parts} />
      <div className="alloc-legend">
        {parts.slice(0, compact ? 3 : 6).map((p) => (
          <span key={p.key}>
            <i style={{ background: p.color }} />
            {p.label} {Math.round((p.value / s.total) * 100)}%
          </span>
        ))}
      </div>
      <span className="card-more">
        {t("자산 전체 보기", "See all assets")} <IconChevronRight size={15} />
      </span>
    </button>
  );
}

export function riskTone(distance: number): "down" | "warn" | "up" {
  return distance < 6 ? "down" : distance < 12 ? "warn" : "up";
}

export function PositionCard({ position: p, onOpen }: { position: Position; onOpen?: () => void }) {
  const s = useStore();
  const mark = s.price(p.symbol);
  const profit = pnl(p, mark);
  const roe = (profit / p.margin) * 100;
  const dist = liqDistance(p, mark);
  const tone = riskTone(dist);
  const body = (
    <>
      <div className="pos-top">
        <TokenIcon token={p.symbol} size={38} />
        <div className="pos-name">
          <b>
            {p.symbol} <span className={`side side-${p.side}`}>{p.side === "long" ? t("롱", "Long") : t("숏", "Short")} {p.leverage}×</span>
          </b>
          <small>
            {tx(p.venue === "binance" ? ["Binance 선물", "Binance Futures"] : "Hyperliquid")} · {num(p.size, 2)} {p.symbol}
          </small>
        </div>
        <div className="pos-pnl">
          <b className={profit >= 0 ? "up" : "down"}>
            {profit >= 0 ? "+" : ""}
            {num(profit, 1)}
          </b>
          <small className={profit >= 0 ? "up" : "down"}>{pct(roe)}</small>
        </div>
      </div>
      <div className="pos-risk">
        <div className="pos-risk-head">
          <span>{t("청산가까지", "To liquidation")}</span>
          <b className={`tone-${tone}`}>{dist.toFixed(1)}%</b>
        </div>
        <Meter value={Math.min(1, dist / 25)} tone={tone} label={t("청산까지 거리", "Distance to liquidation")} />
      </div>
      <dl className="pos-stats">
        <div>
          <dt>{t("진입가", "Entry")}</dt>
          <dd>{usd(p.entry)}</dd>
        </div>
        <div>
          <dt>{t("현재가", "Mark")}</dt>
          <dd>{usd(mark)}</dd>
        </div>
        <div>
          <dt>{t("청산가", "Liq.")}</dt>
          <dd className="down">{usd(liqPrice(p))}</dd>
        </div>
      </dl>
    </>
  );
  return onOpen ? (
    <button className="card pos-card" onClick={onOpen}>
      {body}
    </button>
  ) : (
    <div className="card pos-card">{body}</div>
  );
}

export function QuoteCard({ token }: { token: TokenId }) {
  const s = useStore();
  const m = s.market[token];
  const price = useCountUp(m.price, 400);
  const up = m.change >= 0;
  const hi = m.price * (1 + Math.abs(m.change) / 100 + 0.006);
  const lo = m.price * (1 - Math.abs(m.change) / 100 - 0.009);
  return (
    <div className="card quote-card">
      <div className="quote-top">
        <TokenIcon token={token} size={38} />
        <div>
          <b>{token}</b>
          <small>{tx(TOKENS[token].name)}</small>
        </div>
        <div className="quote-price">
          <b>{usd(price)}</b>
          <Change value={m.change} />
        </div>
      </div>
      <AreaChart points={m.points} tone={up ? "up" : "down"} height={96} />
      <dl className="pos-stats">
        <div>
          <dt>{t("24시간 고가", "24h high")}</dt>
          <dd>{usd(hi)}</dd>
        </div>
        <div>
          <dt>{t("24시간 저가", "24h low")}</dt>
          <dd>{usd(lo)}</dd>
        </div>
        <div>
          <dt>{t("내 보유", "You hold")}</dt>
          <dd>
            {num(s.balance(token), token === "BTC" ? 3 : 2)} {token}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function VenueLogo({ id, size }: { id: Position["venue"]; size?: number }) {
  return <Logo id={id} size={size} />;
}
