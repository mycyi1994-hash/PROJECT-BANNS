import { useState } from "react";
import type { View } from "./app-context";
import {
  IconAlarm,
  IconLink,
  IconSun,
  IconBell,
  IconCopy,
  IconBolt,
  IconChevron,
  IconChevronsLeft,
  IconCompose,
  IconGear,
  IconList,
  IconGhost,
  IconMore,
  IconPie,
  IconPin,
  IconSearch,
  IconShield,
  IconShieldCheck,
  IconTrash,
  IconUsers,
} from "./icons";
import { t, tx } from "./i18n";
import type { Conversation } from "./model";
import { useInbox } from "./inbox";
import { remote } from "./night/client";

type Props = {
  name: string;
  email: string;
  open: boolean;
  onClose: () => void;
  conversations: Conversation[];
  activeId: string | null;
  view: View;
  onOpen: (id: string) => void;
  onNew: () => void;
  onGo: (v: View) => void;
  onPrivate?: () => void;
  onDelete: (id: string) => void;
  onPin: (id: string) => void;
};

export function Sidebar(p: Props) {
  const [query, setQuery] = useState("");
  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [allOpen, setAllOpen] = useState(true);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const match = (c: Conversation) => !q || tx(c.title).toLowerCase().includes(q);
  const pinned = p.conversations.filter((c) => c.pinned && match(c));
  const rest = p.conversations.filter((c) => !c.pinned && match(c));
  const { unread } = useInbox();

  const item = (c: Conversation) => (
    <li key={c.id} className={`conv${c.id === p.activeId && p.view === "chat" ? " is-active" : ""}`}>
      <button className="conv-main" onClick={() => p.onOpen(c.id)}>
        <span className="conv-title">{tx(c.title)}</span>
      </button>
      <button className="conv-more" aria-label={t(`${tx(c.title)} 메뉴`, `Menu for ${tx(c.title)}`)} onClick={() => setMenuFor(menuFor === c.id ? null : c.id)}>
        <IconMore size={16} />
      </button>
      {menuFor === c.id && (
        <div className="popover" onMouseLeave={() => setMenuFor(null)}>
          <button
            onClick={() => {
              p.onPin(c.id);
              setMenuFor(null);
            }}
          >
            <IconPin size={16} /> {c.pinned ? t("고정 해제", "Unpin") : t("고정", "Pin")}
          </button>
          <button
            className="danger"
            onClick={() => {
              p.onDelete(c.id);
              setMenuFor(null);
            }}
          >
            <IconTrash size={16} /> {t("삭제", "Delete")}
          </button>
        </div>
      )}
    </li>
  );

  type Nav = [View, React.ReactNode, string, string?];
  // Talk, Agent (with the night watch) and Records are the main tabs.
  // The vault and the demo tools sit folded under one group: they are not the product's story.
  const nav: Nav[] = [
    ...(remote ? ([["today", <IconSun key="i" />, t("브리핑", "Briefing")]] as Nav[]) : []),
    ["connect", <IconLink key="i" />, remote ? t("계정 및 연결", "Account") : t("연결 체험", "Connections")],
  ];
  const more: Nav[] = [
    ["rules", <IconShield key="i" />, t("금고 규칙", "Vault rules")],
    ["portfolio", <IconPie key="i" />, t("자산", "Assets")],
    ["activity", <IconList key="i" />, t("활동 기록", "Activity")],
    ["journal", <IconCopy key="i" />, t("매매 일지", "Trade journal")],
    ["tasks", <IconAlarm key="i" />, t("예약 작업", "Scheduled")],
    ["checkup", <IconShieldCheck key="i" />, t("보안 점검", "Security checkup")],
    // Demo-only tools: they run on sample data, so a signed-in server user does not see them.
    ...(remote
      ? []
      : ([
          ["inbox", <IconBell key="i" />, t("알림 · 데모", "Notifications · demo"), unread ? String(unread) : undefined],
          ["today", <IconSun key="i" />, t("오늘 일정 · 데모", "Today · demo")],
          ["lab", <IconBolt key="i" />, t("방어 테스트 · 데모", "Attack lab · demo")],
          ["companions", <IconUsers key="i" />, t("컴패니언 · 데모", "Companions · demo")],
        ] as Nav[])),
  ];
  const inMore = more.some(([v]) => v === p.view);
  const [moreOpen, setMoreOpen] = useState(inMore);
  const button = ([view, icon, label, badge]: Nav) => (
    <button key={view} className={p.view === view ? "is-active" : ""} aria-current={p.view === view ? "page" : undefined} onClick={() => p.onGo(view)}>
      {icon}
      <span>{label}</span>
      {badge && <em>{badge}</em>}
    </button>
  );

  return (
    <aside className={`sidebar${p.open ? " is-open" : ""}`} inert={!p.open} aria-hidden={!p.open}>
      <div className="side-head">
        <button className="profile" onClick={() => p.onGo("settings")}>
          <div className="avatar">{p.name.slice(0, 1).toUpperCase() || "B"}</div>
          <div className="profile-name">{p.name}</div>
        </button>
        <button className="round-btn" aria-label={t("사이드바 닫기", "Close sidebar")} onClick={p.onClose}>
          <IconChevronsLeft />
        </button>
      </div>

      <div className="side-scroll">
        <nav className="side-nav">
          {nav.map(button)}
          {p.onPrivate && <button onClick={p.onPrivate}><IconGhost /><span>{t("비공개 채팅", "Private chat")}</span></button>}
          <button className="side-more" onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen || inMore}>
            <IconMore />
            <span>{t("금고 · 실험 기능", "Vault · labs")}</span>
            <IconChevron size={16} className={moreOpen || inMore ? "" : "rot"} />
          </button>
          {(moreOpen || inMore) && <div className="side-sub">{more.map(button)}</div>}
        </nav>

        <div className="side-list">
          {pinned.length > 0 && (
            <section>
              <button className="group-head" onClick={() => setPinnedOpen((o) => !o)} aria-expanded={pinnedOpen}>
                {t("고정됨", "Pinned")} <IconChevron size={16} className={pinnedOpen ? "" : "rot"} />
              </button>
              {pinnedOpen && <ul>{pinned.map(item)}</ul>}
            </section>
          )}
          <section>
            <button className="group-head" onClick={() => setAllOpen((o) => !o)} aria-expanded={allOpen}>
              {t("대화", "Chats")} <IconChevron size={16} className={allOpen ? "" : "rot"} />
            </button>
            {allOpen && <ul>{rest.map(item)}</ul>}
            {pinned.length + rest.length === 0 && <p className="side-empty">{q ? t("결과 없음", "No results") : t("대화 없음", "No chats")}</p>}
          </section>
        </div>

      </div>

      <div className="side-foot">
        {p.conversations.length > 5 ? <label className="search">
          <IconSearch size={18} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("검색", "Search")} aria-label={t("대화 검색", "Search chats")} />
        </label> : <span className="grow" />}
        <button className="round-btn" aria-label={t("설정", "Settings")} onClick={() => p.onGo("settings")}>
          <IconGear />
        </button>
        <button className="round-btn" aria-label={t("새 대화", "New chat")} onClick={p.onNew}>
          <IconCompose />
        </button>
      </div>
    </aside>
  );
}
