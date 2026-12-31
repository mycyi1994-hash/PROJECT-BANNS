import { changeSource, distance, distanceText, type Incident, type Snapshot } from "@banns/watch/engine";
import { t } from "../i18n";

export function changeLabel(r: Incident) {
  switch (changeSource(r)) {
    case "liq": return t("표시가격 그대로 · 예상 청산가 변동", "Mark unchanged · estimate moved");
    case "mark": return t("표시가격만 변동", "Only the mark moved");
    case "both": return t("표시가격과 예상 청산가 모두 변동", "Mark and estimate both moved");
    case "none": return t("두 가격 모두 동일", "Both prices unchanged");
    default: return t("직전 값과 비교할 수 없어요", "No comparable prior reading");
  }
}

/** Only render a fresh current reading. The earlier two points are snapshots, not a price series. */
export function RiskTrace({ r, current }: { r: Incident; current: Snapshot }) {
  const before = changeSource(r) !== "unknown" && r.before;
  const points = [
    { label: t("감지 직전", "Before"), value: before },
    { label: t("첫 감지", "Alert"), value: r.trigger },
    { label: t("지금", "Now"), value: current },
  ];
  return (
    <div className="nw-trace" role="group" aria-label={t("청산가까지 남은 거리", "Gap to liquidation")}>
      <div className="nw-trace-points">
        {points.map(({ label, value }) => (
          <div key={label} className={value && distance(value) <= r.rule.threshold ? "inside" : ""}>
            <span>{label}</span>
            <b>{value ? distanceText(value) : "—"}</b>
          </div>
        ))}
      </div>
      <div className="nw-trace-caption">{t("첫 감지", "At alert")} · {changeLabel(r)}</div>
    </div>
  );
}
