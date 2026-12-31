import { modeName } from "./NightLink";
import { multiUser, remote } from "./night/client";
import { useApp } from "./app-context";
import { useEffect, useState } from "react";
import type { useDecisions } from "./DecisionReview";
import { IconChevronRight, IconClock, IconMoon, IconSun, IconTrend } from "./icons";
import { Sheet, SheetHead } from "./ui";
import { locale, t } from "./i18n";
import { call, sessionToken } from "./server";
import { callStatus, distanceText, latest } from "@banns/watch/engine";
import { kstTime } from "@banns/watch/voice";
import { useWatch } from "./night/WatchContext";
import { MarketCheck } from "./MarketCheck";
import { WalletCard } from "./Wallet";

import { nightLine } from "./night/summary";
export { nightLine } from "./night/summary";

/** What the user has handed to Banns, and where each of those stands now. */
export function Overview({ book, canSave }: { book: ReturnType<typeof useDecisions>; canSave: boolean }) {
  const { go } = useApp();
  const { view } = useWatch();
  const [brief, setBrief] = useState<string | null>();
  useEffect(() => {
    if (!multiUser || !sessionToken()) return;
    let live = true;
    call<{ tasks: { kind: string; args: string }[] }>("brief").then((r) => {
      const task = r.tasks.find((x) => x.kind === "morning_brief");
      if (live) setBrief(task ? String(JSON.parse(task.args).at) : null);
    }, () => undefined);
    return () => { live = false; };
  }, []);
  const [market, setMarket] = useState(false);
  const next = book.items.filter((d) => !d.reviewed && d.due > book.now)[0];
  const watching = !!view?.state.active;
  const off = t("꺼짐", "Off");
  const jobs: { title: string; status: string; on: boolean; Icon: typeof IconSun; open: () => void }[] = [
    {
      title: t("판단 다시 보기", "Look back"), Icon: IconClock, on: book.due.length > 0 || !!next,
      status: book.due.length ? t(`지금 ${book.due.length}건`, `${book.due.length} ready`)
        : next ? new Date(next.due).toLocaleString(locale(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
        : canSave ? t("적어 두기", "Log one") : t("없음", "None"),
      open: () => (book.due.length || next || !canSave ? go("records") : book.edit({ thesis: "" })),
    },
    {
      title: t("아침 브리핑", "Morning briefing"), Icon: IconSun, on: !!brief,
      status: !multiUser ? t("예시", "Sample") : brief ? t(`매일 ${brief}`, `Daily ${brief}`) : brief === null ? off : t("확인 중", "Checking"),
      open: () => go("today"),
    },
    { title: t("야간 감시", "Night watch"), Icon: IconMoon, on: watching, status: watching ? t("켜짐", "On") : off, open: () => go("watch") },
    { title: t("돌파 확인", "Breakout check"), Icon: IconTrend, on: false, status: t("실시간", "Live"), open: () => setMarket(true) },
  ];
  return (
    <div className="page overview partner-agent">
      <WalletCard />
      <section className="agent-jobs">
        {jobs.map(({ title, status, on, Icon, open }) => <button key={title} className={on ? "is-on" : ""} onClick={open}>
          <i><Icon size={20}/></i><b>{title}</b><span>{status}</span>
        </button>)}
      </section>
      {market && <Sheet label={t("돌파 확인", "Breakout check")} onClose={() => setMarket(false)}>
        <SheetHead title={t("돌파 확인", "Breakout check")} onClose={() => setMarket(false)}/>
        <MarketCheck />
      </Sheet>}
      {watching && <CurrentWatch />}
      <LastNight />
    </div>
  );
}

function CurrentWatch() {
  const { go } = useApp();
  const { view, act, busy, stale, error } = useWatch();
  if (!view?.state.active) return null;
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
      <span>
        <b>{t("최근 18시간 · 한국 시간", "Last 18 hours · KST")}</b>
        <small>{line}</small>
      </span>
      <IconChevronRight size={16} />
    </button>
  );
}
