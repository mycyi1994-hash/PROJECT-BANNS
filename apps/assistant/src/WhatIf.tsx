import { useState } from "react";
import { useApp } from "./app-context";
import { num, t } from "./i18n";
import { useStore } from "./store";
import { simulate, type Scope } from "./whatif";

const RANGE = 50;
const signed = (n: number) => `${n >= 0 ? "+" : "-"}$${num(Math.abs(n), Math.abs(n) >= 1000 ? 0 : 2)}`;

/** Drag the market up or down and watch the balance, and the liquidation line, respond. */
export function WhatIf({ move: startMove = -10, scope: startScope = "all" }: { move?: number; scope?: Scope }) {
  const s = useStore();
  const { ask } = useApp();
  const [move, setMove] = useState(Math.max(-RANGE, Math.min(RANGE, startMove)));
  const o = simulate(s, startScope, move);
  const hit = o.positions.find((p) => p.liquidated);
  const watched = o.positions.find((p) => p.affected);
  const liqAt = watched?.liqAt;
  const pos = (v: number) => `${((v + RANGE) / (RANGE * 2)) * 100}%`;
  const showLiq = liqAt !== undefined && Math.abs(liqAt) < RANGE;

  return (
    <div className={`whatif${hit ? " is-hit" : ""}`}>
      <div className="whatif-head">
        <b className={move === 0 ? "" : move > 0 ? "up" : "down"}>
          {move > 0 ? "+" : ""}
          {move}%
        </b>
        <b className={o.delta === 0 ? "" : o.delta > 0 ? "up" : "down"}>{signed(o.delta)}</b>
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
        {showLiq && liqAt !== undefined && (
          <em style={{ left: pos(liqAt) }}>
            {t("청산", "Liq.")} {liqAt.toFixed(1)}%
          </em>
        )}
      </div>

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
