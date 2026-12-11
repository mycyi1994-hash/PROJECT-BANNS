import { useMemo, useState } from "react";
import { useApp } from "./app-context";
import { Change, PositionCard, useAllocation } from "./cards";
import { IconArrowUp, IconPlus, IconSwap } from "./icons";
import { num, pct, t, tx, usd } from "./i18n";
import { TOKENS, liqPrice, pnl, type Position, type TokenId } from "./model";
import { useStore } from "./store";
import { AreaChart, Chips, Donut, Empty, Logo, Sheet, SheetHead, TokenIcon, useCountUp } from "./ui";
import { WhatIf } from "./WhatIf";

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
  const { ask, go } = useApp();
  const [range, setRange] = useState<Range>("1D");
  const [open, setOpen] = useState<Position | null>(null);
  const parts = useAllocation();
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

  const venues = s.venues
    .filter((v) => v.connected)
    .map((v) => ({
      v,
      value:
        s.holdings.filter((h) => h.venue === v.id).reduce((a, h) => a + h.amount * s.price(h.token), 0) +
        s.positions.filter((p) => p.venue === v.id).reduce((a, p) => a + p.margin + pnl(p, s.price(p.symbol)), 0),
    }));

  return (
    <div className="page">
      <section className="hero">
        <small>{t("총자산", "Total balance")}</small>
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

      <div className="quick">
        <button onClick={() => ask(t("BNB 0.5개 USDC로 바꿔줘", "Swap 0.5 BNB to USDC"))}>
          <span>
            <IconSwap size={19} />
          </span>
          {t("스왑", "Swap")}
        </button>
        <button onClick={() => ask(t("지민한테 50 USDC 보내줘", "Send 50 USDC to Jimin"))}>
          <span>
            <IconArrowUp size={19} style={{ transform: "rotate(45deg)" }} />
          </span>
          {t("보내기", "Send")}
        </button>
        <button onClick={() => go("connect")}>
          <span>
            <IconPlus size={19} />
          </span>
          {t("계정 추가", "Add account")}
        </button>
      </div>

      <section className="section">
        <h2 className="section-title">{t("구성", "Allocation")}</h2>
        <div className="card flat alloc-card">
          <Donut parts={parts}>
            <small>{t("자산", "Assets")}</small>
            <b>{parts.length}</b>
          </Donut>
          <ul className="legend">
            {parts.map((p) => (
              <li key={p.key}>
                <i style={{ background: p.color }} />
                <span>{p.label}</span>
                <b>{Math.round((p.value / s.total) * 100)}%</b>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">{t("열린 포지션", "Open positions")}</h2>
        {s.positions.length ? (
          s.positions.map((p) => <PositionCard key={p.id} position={p} onOpen={() => setOpen(p)} />)
        ) : (
          <Empty title={t("열린 포지션이 없어요", "No open positions")} sub={t("선물 포지션을 열면 청산 위험을 여기서 지켜봐요.", "Open a futures position and its liquidation risk shows up here.")} />
        )}
      </section>

      <section className="section">
        <div className="section-row">
          <h2 className="section-title">{t("만약에", "What if")}</h2>
          <button className="link" onClick={() => go("journal")}>
            {t("매매 일지", "Journal")}
          </button>
        </div>
        <div className="card">
          <WhatIf />
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">{t("보유 자산", "Holdings")}</h2>
        <ul className="rows">
          {tokens.map(({ token, amount, value }) => (
            <li key={token}>
              <button className="row" onClick={() => ask(TOKENS[token].stable ? t("내 자산 보여줘", "Show my portfolio") : t(`${token} 지금 어때?`, `How is ${token} doing?`))}>
                <TokenIcon token={token} size={38} />
                <span className="row-text">
                  <b>{token}</b>
                  <small>
                    {num(amount, TOKENS[token].stable ? 0 : token === "BTC" ? 4 : 2)} {token}
                  </small>
                </span>
                <span className="row-end">
                  <b>{usd(value, 0)}</b>
                  {TOKENS[token].stable ? <small className="muted">{tx(TOKENS[token].name)}</small> : <Change value={s.market[token as TokenId].change} />}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="section">
        <h2 className="section-title">{t("계정별", "By account")}</h2>
        <ul className="rows">
          {venues.map(({ v, value }) => (
            <li key={v.id}>
              <button className="row" onClick={() => go("connect")}>
                <Logo id={v.id} size={38} />
                <span className="row-text">
                  <b>{tx(v.name)}</b>
                  <small>{v.connected!.access === "read" ? t("읽기 전용", "Read-only") : t("주문 가능", "Can trade")}</small>
                </span>
                <span className="row-end">
                  <b>{usd(value, 0)}</b>
                  <small className="muted">{Math.round((value / s.total) * 100)}%</small>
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
  const funding = p.size * mark * p.funding;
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
          <dt>{t("미실현 손익", "Unrealized P&L")}</dt>
          <dd className={pnl(p, mark) >= 0 ? "up" : "down"}>
            {pnl(p, mark) >= 0 ? "+" : ""}
            {num(pnl(p, mark), 1)} USDC
          </dd>
        </div>
        <div>
          <dt>{t("수량", "Size")}</dt>
          <dd>
            {num(p.size, 2)} {p.symbol} · {usd(p.size * mark, 0)}
          </dd>
        </div>
        <div>
          <dt>{t("증거금", "Margin")}</dt>
          <dd>{num(p.margin, 1)} USDC</dd>
        </div>
        <div>
          <dt>{t("진입가 → 현재가", "Entry → mark")}</dt>
          <dd>
            {usd(p.entry)} → {usd(mark)}
          </dd>
        </div>
        <div>
          <dt>{t("펀딩비 (8시간)", "Funding (8h)")}</dt>
          <dd>-{num(funding, 2)} USDC</dd>
        </div>
      </dl>
      <div className="sheet-actions stack">
        <button className="btn is-yellow" onClick={() => act(t("증거금 200 USDC 넣어서 청산가 낮춰줘", "Add 200 USDC margin to lower my liquidation price"))}>
          {t("증거금 추가", "Add margin")}
        </button>
        <div className="sheet-actions">
          <button className="btn is-ghost" onClick={() => act(t("절반만 정리해줘", "Close half of it"))}>
            {t("절반 정리", "Close half")}
          </button>
          <button className="btn is-ghost" onClick={() => act(t("포지션 전부 정리해줘", "Close my position"))}>
            {t("전부 정리", "Close all")}
          </button>
        </div>
      </div>
      <p className="fine">{t("모든 주문은 승인 카드에서 한 번 더 확인해요.", "Every order is confirmed once more on an approval card.")}</p>
    </Sheet>
  );
}
