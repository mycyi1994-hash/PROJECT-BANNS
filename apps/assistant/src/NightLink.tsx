import { useApp } from "./app-context";
import { t } from "./i18n";
import { IconChevronRight } from "./icons";
import { distance, distanceText, type State } from "@banns/watch/engine";
import { useWatch, type WatchDraft } from "./night/WatchContext";

export const label = () => t("야간 감시", "Night watch");
export function modeName(s: State) {
  switch (s.mode) {
    case "demo":
      return t("모의 체험", "Simulation");
    case "rehearsal":
      return t("모의 계좌 · 실제 전화", "Drill · real calls");
    case "shadow":
      return t("실계좌 · 관찰", "Live · observe only");
    case "live":
      return t("실계좌 · 실제 전화", "Live · real calls");
  }
}

/** One line above any screen while the watch needs attention; nothing otherwise. */
export function NightLink() {
  const { go } = useApp();
  const { view, stale } = useWatch();
  const s = view?.state;
  const gap = s?.active && s.health === "ok" && !stale ? s.current : undefined;
  const problem = stale || (s?.active && ["degraded", "unsupported"].includes(s.health));
  if (!problem && !(s && gap && distance(gap) <= s.rule.threshold)) return null;
  return (
    <button className="night-link has-alert" onClick={() => go("watch")}>
      <span>
        <b>{label()}</b>
        <small>{gap ? t("청산가까지 ", "Gap ") + distanceText(gap) : t("연결을 확인해 주세요", "Check connection")}</small>
      </span>
      <IconChevronRight size={16} />
    </button>
  );
}

// Store only the requested rule in chat. Private account values are rendered from
// the current unlocked watch and never copied into persisted conversations.
export function WatchCard({ rule }: { rule?: WatchDraft }) {
  const { go } = useApp();
  const { view, setDraft, stale } = useWatch();
  const s = view?.state;
  const active = s?.active;
  const current = active && !stale && s.health === "ok" ? s.current : undefined;
  return (
    <div className="card nw-chat">
      <div className="card-head">
        <span>
          BTCUSDT
        </span>
        <small className="muted">{s ? modeName(s) : label()}</small>
      </div>
      {active ? (
        <dl>
          <div>
            <dt>{t("청산가까지 거리", "Gap to liquidation")}</dt>
            <dd>{current ? distanceText(current) : t("확인 불가", "Unavailable")}</dd>
          </div>
          <div>
            <dt>{t("감시 기준", "Limit")}</dt>
            <dd>{s.rule.threshold}%</dd>
          </div>
        </dl>
      ) : (
        rule && (
          <dl>
            <div>
              <dt>{t("청산가까지 거리", "Gap to liquidation")}</dt>
              <dd>
                {rule.threshold}% {t("이하", "or less")}
              </dd>
            </div>
            <div>
              <dt>{t("종료 시각", "Until")}</dt>
              <dd>{rule.end} KST</dd>
            </div>
          </dl>
        )
      )}
      <button
        className="btn wide is-yellow"
        onClick={() => {
          if (!active && rule) setDraft(rule);
          go("watch");
        }}
      >
        {active
          ? t("감시 상태 보기", "View watch")
          : rule
            ? t("규칙 확인하기", "Review rule")
            : t("야간 감시 열기", "Open night watch")}
      </button>
    </div>
  );
}
