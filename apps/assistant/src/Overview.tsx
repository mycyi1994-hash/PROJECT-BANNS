import { modeName, NightLink } from "./NightLink";
import { multiUser, remote } from "./night/client";
import { useApp } from "./app-context";
import { useEffect, useState } from "react";
import type { useDecisions } from "./DecisionReview";
import { IconBulb, IconChevronRight, IconClock, IconMoon, IconSun } from "./icons";
import { locale, t } from "./i18n";
import { call, sessionToken } from "./server";
import { callStatus, distanceText, latest } from "@banns/watch/engine";
import { kstTime } from "@banns/watch/voice";
import { useWatch } from "./night/WatchContext";
import { MarketCheck } from "./MarketCheck";

import { nightLine } from "./night/summary";
export { nightLine } from "./night/summary";

/** What the user has handed to Banns, and where each of those stands now. */
export function Overview({ book, notes, canSave }: { book: ReturnType<typeof useDecisions>; notes: number; canSave: boolean }) {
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
  const next = book.items.filter((d) => !d.reviewed && d.due > book.now)[0];
  const watching = !!view?.state.active;
  const jobs: { Icon: typeof IconMoon; title: string; status: string; on: boolean; act: string; open: () => void }[] = [
    {
      Icon: IconClock, title: t("판단 다시 보기", "Look back on decisions"), on: book.due.length > 0 || !!next,
      status: book.due.length ? t(`지금 볼 판단 ${book.due.length}건`, `${book.due.length} ready now`)
        : next ? t("다음 ", "Next: ") + new Date(next.due).toLocaleString(locale(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
        : t("기록한 판단이 없어요", "Nothing logged yet"),
      act: book.due.length ? t("보기", "Open") : next ? t("기록", "Records") : t("맡기기", "Set up"),
      open: () => (book.due.length || next || !canSave ? go("records") : book.edit({ thesis: "" })),
    },
    {
      Icon: IconBulb, title: t("내 기준 기억하기", "Remember my principles"), on: notes > 0,
      status: notes ? t(`${notes}개를 대화마다 참고해요`, `${notes} kept in mind in every chat`) : t("아직 남긴 기준이 없어요", "None saved yet"),
      act: notes ? t("보기", "Open") : t("맡기기", "Set up"), open: () => go("records"),
    },
    {
      Icon: IconSun, title: multiUser ? t("아침 브리핑", "Morning briefing") : t("아침 브리핑 예시", "Sample briefing"), on: !!brief,
      status: !multiUser ? t("연습 모드에서는 예시 일정만 보여요", "Practice mode shows a sample only") : brief ? t(`매일 ${brief}`, `Daily at ${brief}`)
        : brief === null ? t("꺼져 있어요", "Off") : t("확인 중", "Checking"),
      act: multiUser && !brief ? t("맡기기", "Set up") : t("보기", "Open"), open: () => go("today"),
    },
    {
      Icon: IconMoon, title: t("야간 감시", "Night watch"), on: watching,
      status: watching ? t("지금 지켜보는 중", "On watch now") : t("꺼져 있어요", "Off"),
      act: watching ? t("보기", "Open") : t("맡기기", "Set up"), open: () => go("watch"),
    },
  ];
  return (
    <div className="page overview partner-agent">
      <section className="agent-jobs">
        <h2>{t("반스에게 맡긴 일", "What Banns is looking after")}</h2>
        {jobs.map(({ Icon, title, status, on, act, open }) => <button key={title} className={on ? "is-on" : ""} onClick={open}>
          <i><Icon size={20}/></i>
          <span><b>{title}</b><small>{status}</small></span>
          <em>{act}</em>
        </button>)}
        <p>{t("반스는 주문을 대신 넣지 않아요. 결정은 늘 직접 해요.", "Banns never places orders. The decision is always yours.")}</p>
      </section>
      {watching && <CurrentWatch />}
      <LastNight />
      <details className="agent-tool">
        <summary>{t("돌파 근거 확인 도구", "Breakout check tool")}<IconChevronRight size={18}/></summary>
        <MarketCheck />
      </details>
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
