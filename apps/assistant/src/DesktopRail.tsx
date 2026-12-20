import { useApp, type View } from "./app-context";
import { t } from "./i18n";
import { IconMoon, IconWave, IconGear, IconList, IconCompose, IconSun, IconLink, IconBulb, IconMenu, IconShieldCheck } from "./icons";
import { useWatch } from "./night/WatchContext";
import { remote } from "./night/client";
import { callStatus, distanceText } from "@banns/watch/engine";
import { kstTime } from "@banns/watch/voice";
import { modeName } from "./NightLink";

export function DesktopRail({ menu }: { menu: () => void }) {
  const { go, view } = useApp();
  const { view: watch, stale } = useWatch();
  const s = watch?.state;
  const status = s && callStatus(s, watch?.config?.callsLeft);
  const items: [View, string, typeof IconSun][] = [
    ["overview", t("홈", "Home"), IconSun],
    ["chat", t("대화", "Talk"), IconCompose],
    ["watch", t("야간 감시", "Night watch"), IconMoon],
    ["watchHistory", t("감시 기록", "Watch history"), IconList],
    ["watchInsights", t("개인화", "Insights"), IconBulb],
    ["today", remote ? t("브리핑", "Briefing") : t("오늘 일정", "Today"), IconShieldCheck],
    ["connect", remote ? t("계정 및 연결", "Account") : t("연결 체험", "Connections"), IconLink],
    ["settings", t("설정", "Settings"), IconGear],
  ];
  return <aside className="desk-rail">
    <button className="brand" onClick={() => go("overview")}><span><IconWave size={25}/></span>Banns</button>
    <nav>{items.map(([id, label, Icon]) =>
      <button key={id} aria-current={view === id ? "page" : undefined} onClick={() => go(id)}><Icon size={20}/>{label}</button>
    )}</nav>
    <button onClick={menu}><IconMenu size={20}/>{t("대화 기록 및 더보기", "Chat history & more")}</button>
    <section><b>{s ? modeName(s) : t("감시 연결", "Watch connection")}</b>
      <small>{stale || (s?.active && ["degraded","unsupported"].includes(s.health)) ? t("연결 확인 필요", "Check connection") :
        s?.active ? t("감시 켜짐", "Watch on") : s ? t("감시 꺼짐", "Watch off") : t("상태 확인 필요", "Check status")}</small>
      {s?.active && <>
        {s.current && <b>BTC · {distanceText(s.current)}</b>}
        <small>{kstTime(s.current?.at ?? s.now)} KST</small>
        <small>{stale || status?.reason ? t("발신 대기 없음", "No pending call") : status?.due ? t("재확인 중", "Rechecking") :
          s.mode === "demo" ? t("모의 전화", "Simulated calls") : t("실제 전화 설정", "Real calls enabled")}</small>
      </>}
    </section>
  </aside>;
}
