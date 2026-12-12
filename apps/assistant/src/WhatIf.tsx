import { useState } from "react";
import { useApp } from "./app-context";
import { IconAlert } from "./icons";
import { num, t, usd } from "./i18n";
import { useStore } from "./store";
import { exposure, simulate, type Scope } from "./whatif";

const RANGE = 50;
const signed = (n: number) => `${n >= 0 ? "+" : "-"}$${num(Math.abs(n), Math.abs(n) >= 1000 ? 0 : 2)}`;

/** Drag the market up or down and watch the balance, and the liquidation line, respond. */
export function WhatIf({ move: startMove = -10, scope: startScope = "all" }: { move?: number; scope?: Scope }) {
  const s = useStore();
  const { ask } = useApp();
  const [move, setMove] = useState(Math.max(-RANGE, Math.min(RANGE, startMove)));
  const [scope, setScope] = useState<Scope>(startScope);
  const coins = exposure(s);
  const o = simulate(s, scope, move);
  const hit = o.positions.find((p) => p.liquidated);
  const watched = o.positions.find((p) => p.affected);
  const liqAt = watched?.liqAt;
  const what = scope === "all" ? t("시장 전체", "The whole market") : scope;
  const pos = (v: number) => `${((v + RANGE) / (RANGE * 2)) * 100}%`;
  const showLiq = liqAt !== undefined && Math.abs(liqAt) < RANGE;

  return (
    <div className={`whatif${hit ? " is-hit" : ""}`}>
      <div className="whatif-scope" role="tablist" aria-label={t("움직이는 대상", "What moves")}>
        {(["all", ...coins] as Scope[]).map((c) => (
          <button key={c} role="tab" aria-selected={scope === c} className={scope === c ? "on" : ""} onClick={() => setScope(c)}>
            {c === "all" ? t("전체", "All") : c}
          </button>
        ))}
      </div>

      <div className="whatif-head">
        <div>
          <small>{what}</small>
          <b className={move === 0 ? "" : move > 0 ? "up" : "down"}>
            {move > 0 ? "+" : ""}
            {move}%
          </b>
        </div>
        <div className="whatif-total">
          <small>{t("총자산", "Total")}</small>
          <b>{usd(o.after, 0)}</b>
          <span className={o.delta >= 0 ? "up" : "down"}>{signed(o.delta)}</span>
        </div>
      </div>

      <div className="whatif-track">
        {showLiq && liqAt !== undefined && (
          <>
            <i className="whatif-zone" style={liqAt < 0 ? { left: 0, width: pos(liqAt) } : { left: pos(liqAt), right: 0 }} />
            <i className="whatif-liq" style={{ left: pos(liqAt) }} />
          </>
        )}
        <i className="whatif-zero" />
        <input
          type="range"
          min={-RANGE}
          max={RANGE}
          step={1}
          value={move}
          onChange={(e) => setMove(+e.target.value)}
          aria-label={t("가격 변화 (%)", "Price change (%)")}
          aria-valuetext={`${move}%`}
        />
      </div>
      <div className="whatif-scale" aria-hidden="true">
        <span>-{RANGE}%</span>
        {showLiq && liqAt !== undefined && (
          <em style={{ left: pos(liqAt) }}>
            {t("청산", "Liq.")} {liqAt.toFixed(1)}%
          </em>
        )}
        <span>+{RANGE}%</span>
      </div>

      <div className="whatif-presets">
        {[-30, -10, 10, 30].map((v) => (
          <button key={v} className={move === v ? "on" : ""} onClick={() => setMove(v)}>
            {v > 0 ? "+" : ""}
            {v}%
          </button>
        ))}
      </div>

      <dl className="whatif-rows">
        <div>
          <dt>{t("현물", "Spot")}</dt>
          <dd className={o.spotDelta === 0 ? "" : o.spotDelta > 0 ? "up" : "down"}>{signed(o.spotDelta)}</dd>
        </div>
        {o.positions.map((p) => (
          <div key={p.position.id}>
            <dt>
              {p.position.symbol} {p.position.side === "long" ? t("롱", "long") : t("숏", "short")} {p.position.leverage}x
            </dt>
            <dd className={p.liquidated ? "down" : p.change === 0 ? "" : p.change > 0 ? "up" : "down"}>
              {p.liquidated ? t(`청산 · ${signed(p.change)}`, `Liquidated · ${signed(p.change)}`) : signed(p.change)}
            </dd>
          </div>
        ))}
      </dl>

      {hit ? (
        <div className="whatif-alert">
          <IconAlert size={17} />
          <p>{t(`${hit.position.symbol} ${hit.liqAt.toFixed(1)}%에서 청산`, `${hit.position.symbol} liquidates at ${hit.liqAt.toFixed(1)}%`)}</p>
        </div>
      ) : null}
      {hit && (
        <div className="whatif-acts">
          <button className="btn is-soft small" onClick={() => ask(t("증거금 200 USDC 넣어 청산가 낮춰줘", "Add 200 USDC margin to lower my liquidation price"))}>
            {t("증거금 넣기", "Add margin")}
          </button>
          <button className="btn is-soft small" onClick={() => ask(t("절반만 정리해줘", "Close half of it"))}>
            {t("절반 정리", "Close half")}
          </button>
        </div>
      )}
    </div>
  );
}
