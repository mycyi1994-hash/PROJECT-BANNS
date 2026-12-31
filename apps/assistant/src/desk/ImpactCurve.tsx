import { Check } from "lucide-react";
import { t } from "../i18n";
import { estimate } from "./bsc";
import { number, type Evidence } from "./Evidence";

// Values are all from one block. The fill is relative to the largest
// displayed impact, never a time series or a probability.
export function ImpactCurve({ e }: { e: Evidence }) {
  const rows = ["0.1", "1", "10", "100"].map((size) => ({ size, ...estimate(e.pool, size)! }));
  // Keep non-preset inputs comparable without changing draft text (e.g. 3.00).
  if (e.quote && rows.every((r) => Number(r.size) !== Number(e.size))) {
    rows.push({ size: e.size, ...e.quote });
    rows.sort((a, b) => Number(a.size) - Number(b.size));
  }
  const maximum = rows.at(-1)!.impact;
  return (
    <section className="marketDepth">
      <header>
        <span>{t("수량", "Size")} · WBNB</span>
        <span>{t("수령액", "Output")} · USDT</span>
        <span>{t("가격 영향", "Price impact")}</span>
      </header>
      <div className="sizeStops">
        {rows.map(({ size, impact, out }) => {
          const selected = !!e.quote && Number(e.size) === Number(size);
          return (
            <button
              key={size}
              aria-label={size + " WBNB"}
              aria-pressed={selected}
              aria-description={number(out, out < 0.01 ? 8 : 4) + " USDT, " + number(impact, 6) + "%"}
              onClick={() => e.amount(size)}
            >
              <b>
                {size} {selected && <Check size={15} />}
              </b>
              <span>{number(out, out < 0.01 ? 8 : 4)}</span>
              <strong>
                <em aria-hidden="true">
                  <i style={{ width: (impact * 100) / maximum + "%" }} />
                </em>
                {number(impact, 6)}%
              </strong>
            </button>
          );
        })}
      </div>
    </section>
  );
}
