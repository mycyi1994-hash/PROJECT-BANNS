import { useMemo, useState } from "react";
import { useApp } from "./app-context";
import { PositionCard, TOKEN_COLOR } from "./cards";
import { num, pct, t, tx, usd } from "./i18n";
import { TOKENS, liqPrice, pnl, type Position } from "./model";
import { useStore } from "./store";
import { positionQuestions } from "./whatif";
import { AreaChart, Chips, Empty, Sheet, SheetHead, TokenIcon, useCountUp } from "./ui";

type Range = "1D" | "1W" | "1M";

/** A believable balance history that ends at the current total. */
function series(range: Range, end: number, changePct: number) {
  const n = range === "1D" ? 48 : range === "1W" ? 56 : 60;
  const swing = range === "1D" ? changePct : range === "1W" ? 4.2 : 9.5;
  const start = end / (1 + swing / 100);
  // A smooth random walk, then tilted so it starts and ends exactly where it should.
  let seed = range === "1D" ? 17 : range === "1W" ? 5 : 29;
  const walk: number[] = [0];
  let v = 0;
  let drift = 0;
  for (let i = 1; i < n; i++) {
    seed = (seed * 9301 + 49297) % 233280;
    drift = drift * 0.72 + (seed / 233280 - 0.5);
    v += drift;
    walk.push(v);
  }
  const span = Math.max(...walk) - Math.min(...walk) || 1;
  const amp = Math.max(Math.abs(end - start) * 0.9, end * 0.004);
  const out = walk.map((w, i) => {
    const k = i / (n - 1);
    return start + (end - start) * k + ((w - walk[n - 1] * k) / span) * amp;
  });
  return { points: out, swing };
}

export function Portfolio() {
  const s = useStore();
  const { ask } = useApp();
  const [range, setRange] = useState<Range>("1D");
  const [open, setOpen] = useState<Position | null>(null);
  const total = useCountUp(s.total);
  // Rebuild the curve only when the range changes, so it does not wobble with every tick.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const chart = useMemo(() => series(range, s.total, s.dayChange.pct), [range]);
  const change = range === "1D" ? s.dayChange.pct : chart.swing;
  const changeUsd = range === "1D" ? s.dayChange.usd : s.total - s.total / (1 + chart.swing / 100);

  const tokens = [...new Set(s.holdings.map((h) => h.token))]
    .map((token) => ({ token, amount: s.balance(token), value: s.balance(token) * s.price(token) }))
    .filter((x) => x.value > 0.5)
    .sort((a, b) => b.value - a.value);

  return (
    <div className="page">
      <section className="hero">
        <b className="hero-num">{usd(total, 0)}</b>
        <span className={`delta ${change >= 0 ? "up" : "down"}`}>
          {changeUsd >= 0 ? "+" : "-"}${num(Math.abs(changeUsd))} · {pct(change)}
        </span>
      </section>
      <AreaChart points={chart.points} tone={change >= 0 ? "up" : "down"} height={132} />
      <Chips
        label={t("기간", "Range")}
        value={range}
        onChange={setRange}
        options={[
          ["1D", t("1일", "1D")],
          ["1W", t("1주", "1W")],
          ["1M", t("1달", "1M")],
        ]}
      />


      {s.positions.length > 0 && (
        <section className="section">
          {s.positions.map((p) => (
            <PositionCard key={p.id} position={p} onOpen={() => setOpen(p)} />
          ))}
        </section>
      )}

      <section className="section">
        {!tokens.length && !s.positions.length && <Empty title={t("자산 없음", "No assets")} />}
        <ul className="rows">
          {tokens.map(({ token, value }) => (
            <li key={token}>
              <button className="row" onClick={() => ask(TOKENS[token].stable ? t("내 자산 보여줘", "Show my portfolio") : t(`${token} 지금 어때?`, `How is ${token} doing?`))}>
                <TokenIcon token={token} size={38} />
                <b className="hold-name">{token}</b>
                <i className="hold-bar" aria-hidden="true">
                  <i style={{ width: `${(value / tokens[0].value) * 100}%`, background: TOKEN_COLOR[token] }} />
                </i>
                <span className="row-end">
                  <b>{usd(value, 0)}</b>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {open && <PositionSheet position={s.positions.find((p) => p.id === open.id) ?? open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function PositionSheet({ position: p, onClose }: { position: Position; onClose: () => void }) {
  const s = useStore();
  const { ask } = useApp();
  const mark = s.price(p.symbol);
  const liq = liqPrice(p);
  const pts = s.market[p.symbol].points;
  const max = Math.max(...pts);
  const min = Math.min(...pts);
  // Place the liquidation line where it would sit if the chart were scaled to include it.
  const liqAt = Math.min(0.96, 0.82 + (1 - (mark - liq) / mark) * 0.1);
  const act = (q: string) => {
    onClose();
    ask(q);
  };
  return (
    <Sheet label={t(`${p.symbol} 포지션`, `${p.symbol} position`)} onClose={onClose} tall>
      <SheetHead
        lead={<TokenIcon token={p.symbol} size={36} />}
        title={
          <>
            {p.symbol} <span className={`side side-${p.side}`}>{p.side === "long" ? t("롱", "Long") : t("숏", "Short")} {p.leverage}×</span>
          </>
        }
        onClose={onClose}
      />
      <AreaChart points={pts.map((v) => v - (max - min) * 0.2)} tone={pnl(p, mark) >= 0 ? "up" : "down"} height={128} mark={{ at: liqAt, label: t(`청산 ${usd(liq)}`, `Liq. ${usd(liq)}`) }} />
      <dl className="kv">
        <div>
          <dt>{t("손익", "P&L")}</dt>
          <dd className={pnl(p, mark) >= 0 ? "up" : "down"}>
            {pnl(p, mark) >= 0 ? "+" : ""}
            {num(pnl(p, mark), 1)} USDC
          </dd>
        </div>
        <div>
          <dt>{t("증거금", "Margin")}</dt>
          <dd>{num(p.margin, 1)} USDC</dd>
        </div>
      </dl>
      <div className="sheet-actions stack">
        <button className="btn is-yellow" onClick={() => act(tx(positionQuestions.margin))}>
          {t("증거금 모의 계산", "Simulate margin")}
        </button>
        <div className="sheet-actions">
          <button className="btn is-ghost" onClick={() => act(tx(positionQuestions.half))}>
            {t("절반 정리 시 손익", "P&L if half closed")}
          </button>
          <button className="btn is-ghost" onClick={() => act(tx(positionQuestions.full))}>
            {t("전부 정리 시 손익", "P&L if all closed")}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
