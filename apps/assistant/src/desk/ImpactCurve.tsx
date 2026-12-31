import { useId } from "react";
import { t } from "../i18n";
import { estimate } from "./bsc";
import { number, type useEvidence } from "./Evidence";

// Each x unit is one decade of hypothetical WBNB size at the same finalized block.
export function ImpactCurve({ e }: { e: ReturnType<typeof useEvidence> }) {
  const gradient = useId();
  const marks = [0.1, 1, 10, 100];
  const last = 72;
  const max = estimate(e.pool, "100")!.impact;
  const samples = Array.from({ length: last + 1 }, (_, i) => {
    const amount = Math.pow(10, (3 * i) / last - 1).toFixed(8);
    const pct = estimate(e.pool, amount)!.impact;
    return [(i * 360) / last, 90 - (pct / max) * 82].join(",");
  });
  const focus = e.quote && Number(e.size) >= 0.1 && Number(e.size) <= 100;
  const x = focus ? (Math.log10(Number(e.size)) + 1) * 120 : 0;
  const y = focus ? 90 - (e.quote!.impact / max) * 82 : 0;
  const line = "M" + samples.join(" L");
  return (
    <div className="impactCurve">
      <div>
        <span>{t("가격 영향", "Price impact")}</span>
        <b>{e.quote ? number(e.quote.impact, 6) + "%" : "—"}</b>
      </div>
      <div className="impactChart">
        <svg viewBox="-5 0 370 99" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".32" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
            </linearGradient>
          </defs>
          {[8, 49, 90].map((n) => (
            <path key={n} d={"M0 " + n + "h360"} stroke="var(--fine)" strokeDasharray="3 4" />
          ))}
          <path d={line + " V90 H0 Z"} fill={"url(#" + gradient + ")"} stroke="none" />
          <path d={line} fill="none" stroke="currentColor" strokeWidth="2" />
          {focus && (
            <>
              <path d={"M" + x + " 5 V91"} stroke="currentColor" strokeDasharray="3 4" opacity=".55" />
              <circle cx={x} cy={y} r="4.5" fill="currentColor" stroke="var(--ink-bg)" strokeWidth="2" />
            </>
          )}
        </svg>
        <small>{number(max, 4)}%</small>
      </div>
      <div className="sizeStops">
        {marks.map((m) => (
          <button
            key={m}
            aria-pressed={Number(e.size) === m}
            onClick={() => e.amount(String(m))}
            title={m + " WBNB · " + number(estimate(e.pool, String(m))!.impact, 6) + "%"}
          >
            {m}
          </button>
        ))}
      </div>
      <small>{t("매도 수량 · WBNB · 로그 축", "Sell size · WBNB · log scale")}</small>
    </div>
  );
}
