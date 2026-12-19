import { useApp } from "./app-context";
import { t } from "./i18n";
import { IconAlert, IconChevronRight, IconMoon } from "./icons";
import { distance, distanceText, latest, learn, type State } from "@banns/watch/engine";
import { useWatch, type WatchDraft } from "./night/WatchContext";
import { remote } from "./night/client";
import { TokenIcon } from "./ui";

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

export function NightLink({ alertOnly = false }: { alertOnly?: boolean }) {
  const { go } = useApp();
  const { view, locked, stale, setup } = useWatch();
  const s = view?.state;
  const gap = s?.active && s.health === "ok" && !stale ? s.current : undefined;
  const problem = stale || (s?.active && ["degraded", "unsupported"].includes(s.health));
  const breached = s && gap && distance(gap) <= s.rule.threshold;
  const r = s && latest(s);
  const alert = problem || (breached && !r?.acknowledged);
  const proposal = s && !s.active && learn(s).suggest;
  if (alertOnly && !alert) return null;
  // Nothing is running yet: this is the main thing to do on the overview.
  const primary = !alert && !s?.active;
  const status = setup
    ? t("남은 연결을 마치면 켤 수 있어요", "Finish connecting to turn it on")
    : locked
    ? remote
      ? t("가입하고 시작하기", "Join to start")
      : t("잠금 해제", "Unlock")
    : problem
      ? t("연결을 확인해 주세요", "Check connection")
      : !s
        ? t("연결 중", "Connecting")
        : proposal
          ? t("대기 시간을 다시 정해 볼까요?", "Review my suggestion")
          : s.active
            ? modeName(s) +
              " · " +
              (gap
                ? t("청산가까지 ", "Gap ") + distanceText(gap)
                : s.health === "closed"
                  ? t("포지션 없음", "No position")
                  : t("확인 중", "Checking"))
            : s.mode === "demo"
              ? t("오늘 밤, 제가 지켜볼까요?", "Want me to watch overnight?")
              : modeName(s);
  return (
    <button
      className={"night-link" + (alert ? " has-alert" : primary ? " is-primary" : "")}
      onClick={() => go(setup ? "today" : proposal ? "watchInsights" : "watch")}
    >
      <span className="watch-glyph">{alert ? <IconAlert size={19} /> : <IconMoon size={19} />}</span>
      <span>
        <b>{label()}</b>
        <small>{status}</small>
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
          <TokenIcon token="BTC" size={24} />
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
