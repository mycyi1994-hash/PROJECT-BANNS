import { useState, type ReactNode } from "react";
import type { View } from "./app-context";
import { IconGear, IconLink, IconList, IconMore, IconPin, IconSun, IconTrash, IconTrend, IconX } from "./icons";
import { t, tx } from "./i18n";
import type { Conversation } from "./model";
import { remote } from "./night/client";

type Props = {
  open: boolean;
  onClose: () => void;
  conversations: Conversation[];
  activeId: string | null;
  view: View;
  onOpen: (id: string) => void;
  onGo: (v: View) => void;
  onDelete: (id: string) => void;
  onPin: (id: string) => void;
};

/** The way to everything that is not the wallet, and the talks so far. */
export function Sidebar(p: Props) {
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const nav: [View, ReactNode, string][] = [
    ["trades", <IconTrend key="i"/>, t("내 매매", "My trades")],
    ["records", <IconList key="i"/>, t("내 기록", "Records")],
    ...(remote ? [["today", <IconSun key="i"/>, t("브리핑", "Briefing")], ["connect", <IconLink key="i"/>, t("계정", "Account")]] as [View, ReactNode, string][] : []),
    ["settings", <IconGear key="i"/>, t("설정", "Settings")],
  ];
  return <aside className={`sidebar${p.open ? " is-open" : ""}`} inert={!p.open} aria-hidden={!p.open}>
    <div className="side-head"><button className="round-btn" aria-label={t("메뉴 닫기", "Close menu")} onClick={p.onClose}><IconX/></button></div>
    <div className="side-scroll">
      <nav className="side-nav">{nav.map(([view, icon, label]) =>
        <button key={view} aria-current={p.view === view ? "page" : undefined} onClick={() => p.onGo(view)}>{icon}<span>{label}</span></button>)}</nav>
      {p.conversations.length > 0 && <ul className="side-list" aria-label={t("대화", "Chats")}>
        {[...p.conversations].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned)).map((c) =>
          <li key={c.id} className={`conv${c.id === p.activeId && p.view === "chat" ? " is-active" : ""}`}>
            <button className="conv-main" onClick={() => p.onOpen(c.id)}><span className="conv-title">{tx(c.title)}</span></button>
            <button className="conv-more" aria-label={t(`${tx(c.title)} 메뉴`, `Menu for ${tx(c.title)}`)} onClick={() => setMenuFor(menuFor === c.id ? null : c.id)}><IconMore size={16}/></button>
            {menuFor === c.id && <div className="popover" onMouseLeave={() => setMenuFor(null)}>
              <button onClick={() => { p.onPin(c.id); setMenuFor(null); }}><IconPin size={16}/> {c.pinned ? t("고정 해제", "Unpin") : t("고정", "Pin")}</button>
              <button className="danger" onClick={() => { p.onDelete(c.id); setMenuFor(null); }}><IconTrash size={16}/> {t("삭제", "Delete")}</button>
            </div>}
          </li>)}
      </ul>}
    </div>
  </aside>;
}
