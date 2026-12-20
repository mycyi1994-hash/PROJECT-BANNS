import { modeName, NightLink } from "./NightLink";
import { multiUser, remote } from "./night/client";
import { useApp } from "./app-context";
import { IconChevronRight, IconMoon } from "./icons";
import { t } from "./i18n";
import { callStatus, distanceText, latest } from "@banns/watch/engine";
import { kstTime } from "@banns/watch/voice";
import { useWatch } from "./night/WatchContext";
import { MarketCheck } from "./MarketCheck";

import { nightLine } from "./night/summary";
export { nightLine } from "./night/summary";

export function Overview() {
  const { go } = useApp();
  const { view } = useWatch();
  return (
    <div className="page overview partner-agent">
      {view?.state.active && <CurrentWatch />}
      <MarketCheck />
      <section className="agent-rows">
        <h2>{t("내 도구", "My tools")}</h2>
        <button onClick={() => go("today")}>{multiUser ? t("아침 브리핑", "Morning briefing") : t("시장 일정 예시", "Sample calendar")}<IconChevronRight size={18}/></button>
        {!view?.state.active && <button onClick={() => go("watch")}>{t("야간 감시", "Night watch")}<IconChevronRight size={18}/></button>}
        <button onClick={() => go("watchHistory")}>{t("감시 기록", "Watch history")}<IconChevronRight size={18}/></button>
        <button onClick={() => go("connect")}>{multiUser ? t("계정 및 연결", "Account") : t("거래소 연결 체험", "Connection demo")}<IconChevronRight size={18}/></button>
      </section>
      <LastNight />
    </div>
  );
}

function CurrentWatch() {
  const { go } = useApp();
  const { view, act, busy, stale, error } = useWatch();
  if (!view?.state.active) return <NightLink />;
  const s = view.state;
  const r = latest(s);
  const { due, remain, inside, reason } = callStatus(s, view.config?.callsLeft);
  const reading = !stale && s.health === "ok" ? s.current : undefined;
  const problem = stale || ["degraded", "unsupported"].includes(s.health);
  const title = problem ? t("거래소에서 직접 확인하세요", "Check the exchange directly")
    : inside ? t("청산 위험 경고", "Liquidation risk alert")
    : s.health === "closed" ? t("열린 포지션 없음", "No open position")
    : reading ? t("감시 중 · 경고 기준 미도달", "Monitoring · no active alert") : t("조회 중", "Checking");
  const detail = problem ? t("최신 값을 확인할 수 없어요", "Fresh data unavailable")
    : reason === "shadow" ? t("관찰 전용 · 전화 없음", "Observe only · no calls")
    : reason === "push" ? t("알림만 받기", "Alerts only")
    : reason === "quota" ? t("24시간 발신 한도 소진", "Call limit reached")
    : reason === "ending" ? t("종료 임박 · 발신 불가", "Ending soon · no call")
    : due ? remain + t("초 뒤에도 경고가 계속되면 발신 시도", "s until recheck before calling")
    : r?.acknowledged ? t("확인함 · 감시 계속", "Acknowledged · still monitoring") : modeName(s);
  return <section className={"current-watch" + (inside || problem ? " caution" : "")}>
    <button className="watch-overview" onClick={() => go("watch")}>
      <span className="row-title">BTCUSDT {reading?.side} · {modeName(s)} <IconChevronRight size={18} /></span>
      <strong>{title}</strong>
      {reading && <span>{t("청산가까지", "Gap to liquidation")} <b>{distanceText(reading)}</b> · {t("경고 기준", "Alert at")} {s.rule.threshold}% {t("이하", "or less")}</span>}
      <span>{detail}</span>
      <small>{t("최근 갱신", "Last update")} {kstTime(reading?.at ?? s.now)} KST</small>
    </button>
    {inside && r && !r.acknowledged && <button className="btn is-yellow wide" disabled={busy} onClick={() => void act({ type: "ack", id: r.id })}>
      {due ? t("확인했어요 · 이번 전화 취소", "Acknowledge · cancel pending call") : t("위험 확인", "Acknowledge alert")}
    </button>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

function LastNight() {
  const { go } = useApp();
  const { view } = useWatch();
  const s = view?.state;
  const line = s && nightLine(s, remote ? Date.now() : Math.max(Date.now(), s.now));
  if (!line) return null;
  return (
    <button className="night-link last-night" onClick={() => go("watchHistory")}>
      <span className="watch-glyph">
        <IconMoon size={19} />
      </span>
      <span>
        <b>{t("최근 18시간 · 한국 시간", "Last 18 hours · KST")}</b>
        <small>{line}</small>
      </span>
      <IconChevronRight size={16} />
    </button>
  );
}
