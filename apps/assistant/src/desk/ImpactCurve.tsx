import { t } from "../i18n";
import { estimate } from "./bsc";
import { number, type useEvidence } from "./Evidence";
// Exact values remain visible even when the smallest differences are subpixel.
export function ImpactCurve({ e }: { e: ReturnType<typeof useEvidence> }) {
  const amounts = ["0.1", "1", "10", "100"];
  const maximum = estimate(e.pool, "100")!.impact;
  return (
    <section className="impactScale">
      <header>
        <span>{t("수량 · WBNB", "Size · WBNB")}</span>
        <span>{t("가격 영향", "Price impact")}</span>
      </header>
      <div className="sizeStops">
        {amounts.map((s) => {
          const q = estimate(e.pool, s)!;
          return (
            <button
              key={s}
              aria-label={s + " WBNB"}
              aria-pressed={Number(e.size) === Number(s)}
              onClick={() => e.amount(s)}
            >
              <b>{s}</b>
              <span>
                <i style={{ width: (q.impact * 100) / maximum + "%" }} />
              </span>
              <strong>{number(q.impact, 6)}%</strong>
            </button>
          );
        })}
      </div>
    </section>
  );
}
