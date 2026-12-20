import { useApp, type View } from "./app-context";
import { t, tx } from "./i18n";
import { IconMoon, IconGear, IconCompose, IconList, IconLink, IconMenu, IconGrid, IconPlus, IconWave } from "./icons";
import { remote } from "./night/client";
import type { Conversation } from "./model";

export function DesktopRail({ menu, recent, resume, start, active }: {
  menu: () => void; recent: Conversation[]; resume: (id: string) => void; start: () => void; active: string | null;
}) {
  const { go, view } = useApp();
  const items: [View, string, typeof IconList][] = [
    ["chat", t("대화", "Talk"), IconWave],
    ["overview", t("에이전트", "Agent"), IconGrid],
    ["records", t("내 기록", "Records"), IconList],
  ];
  return <aside className="desk-rail">
    <button className="brand" onClick={start}><span><i/></span>Banns</button>
    <button className="new-talk" onClick={start}><IconPlus size={19}/>{t("새 대화", "New chat")}</button>
    <nav>{items.map(([id, label, Icon]) =>
      <button key={id} aria-current={view === id ? "page" : undefined} onClick={() => go(id)}><Icon size={20}/>{label}</button>
    )}</nav>
    <div className="rail-history">
      <h2>{t("최근 대화", "Recent chats")}</h2>
      {recent.slice(0,5).map(c => <button key={c.id} aria-current={active === c.id && view === "chat" || undefined} onClick={() => resume(c.id)}>
        <IconCompose size={16}/><span>{tx(c.title)}</span>
      </button>)}
      {!recent.length && <p>{t("시작한 대화가 여기에 남아요.", "Your chats will appear here.")}</p>}
    </div>
    <div className="rail-foot">
      <button onClick={() => go("watch")}><IconMoon size={18}/>{t("야간 감시", "Night watch")}</button>
      <button onClick={() => go("connect")}><IconLink size={18}/>{remote ? t("계정 및 연결", "Account") : t("연결 체험", "Connections")}</button>
      <button onClick={() => go("settings")}><IconGear size={18}/>{t("설정", "Settings")}</button>
      <button onClick={menu}><IconMenu size={18}/>{t("전체 메뉴", "All tools")}</button>
    </div>
  </aside>;
}
