import { useState } from "react";
import type { View } from "./app-context";
import {
  IconAlarm,
  IconBell,
  IconCopy,
  IconBolt,
  IconChevron,
  IconChevronsLeft,
  IconCompose,
  IconGear,
  IconList,
  IconMore,
  IconPie,
  IconPin,
  IconSearch,
  IconShield,
  IconShieldCheck,
  IconTrash,
  IconUsers,
  IconWave,
} from "./icons";
import { ago, t, tx } from "./i18n";
import type { Conversation } from "./model";
import { loadDone } from "./Lab";
import { useStore } from "./store";
import { useInbox } from "./inbox";
import { checks, checkupScore } from "./Checkup";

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
  onDelete: (id: string) => void;
  onPin: (id: string) => void;
};

export function Sidebar(p: Props) {
  const s = useStore();
  const [query, setQuery] = useState("");
  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [allOpen, setAllOpen] = useState(true);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const match = (c: Conversation) => !q || tx(c.title).toLowerCase().includes(q);
  const pinned = p.conversations.filter((c) => c.pinned && match(c));
  const rest = p.conversations.filter((c) => !c.pinned && match(c));
  const blockedCount = s.activity.filter((a) => a.kind === "blocked").length;
  const { unread } = useInbox();

  const item = (c: Conversation) => (
    <li key={c.id} className={`conv${c.id === p.activeId && p.view === "chat" ? " is-active" : ""}`}>
      <button className="conv-main" onClick={() => p.onOpen(c.id)}>
        <span className="conv-title">{tx(c.title)}</span>
        <span className="conv-when">
          {c.voice && <IconWave size={13} />}
          {ago(c.at)}
        </span>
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

  const nav: [View, React.ReactNode, string, string?][] = [
    ["inbox", <IconBell key="i" />, t("알림", "Notifications"), unread ? t(`새 알림 ${unread}`, `${unread} new`) : undefined],
    ["portfolio", <IconPie key="i" />, t("자산", "Assets")],
    ["rules", <IconShield key="i" />, t("내 규칙", "My rules"), String(s.rules.length)],
    ["checkup", <IconShieldCheck key="i" />, t("보안 점검", "Security checkup"), t(`${checkupScore(checks(s))}점`, `${checkupScore(checks(s))}`)],
    ["lab", <IconBolt key="i" />, t("방어 테스트", "Attack lab"), `${Object.values(loadDone()).filter(Boolean).length}/5`],
    ["activity", <IconList key="i" />, t("활동 기록", "Activity"), blockedCount ? t(`차단 ${blockedCount}`, `${blockedCount} blocked`) : undefined],
    ["journal", <IconCopy key="i" />, t("매매 일지", "Trade journal")],
    ["tasks", <IconAlarm key="i" />, t("예약 작업", "Scheduled")],
    ["companions", <IconUsers key="i" />, t("컴패니언", "Companions")],
  ];

  return (
    <aside className={`sidebar${p.open ? " is-open" : ""}`} inert={!p.open}>
      <div className="side-head">
        <button className="profile" onClick={() => p.onGo("settings")}>
          <div className="avatar">{p.name.slice(0, 1).toUpperCase() || "B"}</div>
          <div>
            <div className="profile-name">{p.name}</div>
            <div className="profile-plan">{p.email || "Banns"}</div>
          </div>
        </button>
        <button className="round-btn" aria-label={t("사이드바 닫기", "Close sidebar")} onClick={p.onClose}>
          <IconChevronsLeft />
        </button>
      </div>

      <div className="side-scroll">
        <nav className="side-nav">
          {nav.map(([view, icon, label, badge]) => (
            <button key={view} className={p.view === view ? "is-active" : ""} onClick={() => p.onGo(view)}>
              {icon}
              <span>{label}</span>
              {badge && <em>{badge}</em>}
            </button>
          ))}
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
            {q && pinned.length + rest.length === 0 && <p className="side-empty">{t(`“${query}”와 맞는 대화가 없어요`, `No chats match “${query}”`)}</p>}
          </section>
        </div>

      </div>

      <div className="side-foot">
        <label className="search">
          <IconSearch size={18} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("검색", "Search")} aria-label={t("대화 검색", "Search chats")} />
        </label>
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
