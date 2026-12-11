import { useState } from "react";
import type { Conversation } from "./data";
import type { View } from "./App";
import {
  IconAlarm,
  IconChevron,
  IconChevronsLeft,
  IconCompose,
  IconGear,
  IconMore,
  IconPin,
  IconSearch,
  IconTrash,
  IconUsers,
  IconWave,
} from "./icons";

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
  onTasks: () => void;
  onCompanions: () => void;
  onSettings: () => void;
  onDelete: (id: string) => void;
  onPin: (id: string) => void;
};

export function Sidebar(p: Props) {
  const [query, setQuery] = useState("");
  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [allOpen, setAllOpen] = useState(true);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const q = query.trim();
  const match = (c: Conversation) => !q || c.title.includes(q);
  const pinned = p.conversations.filter((c) => c.pinned && match(c));
  const rest = p.conversations.filter((c) => !c.pinned && match(c));

  const item = (c: Conversation) => (
    <li key={c.id} className={`conv${c.id === p.activeId && p.view === "chat" ? " is-active" : ""}`}>
      <button className="conv-main" onClick={() => p.onOpen(c.id)}>
        <span className="conv-title">{c.title}</span>
        <span className="conv-when">
          {c.voice && <IconWave size={13} />}
          {c.when}
        </span>
      </button>
      <button
        className="conv-more"
        aria-label={`${c.title} 메뉴`}
        onClick={() => setMenuFor(menuFor === c.id ? null : c.id)}
      >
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
            <IconPin size={16} /> {c.pinned ? "고정 해제" : "고정"}
          </button>
          <button
            className="danger"
            onClick={() => {
              p.onDelete(c.id);
              setMenuFor(null);
            }}
          >
            <IconTrash size={16} /> 삭제
          </button>
        </div>
      )}
    </li>
  );

  return (
    <aside className={`sidebar${p.open ? " is-open" : ""}`} inert={!p.open}>
      <div className="side-head">
        <div className="profile">
          <div className="avatar">{p.name.slice(0, 1) || "나"}</div>
          <div>
            <div className="profile-name">{p.name}</div>
            <div className="profile-plan">{p.email || "Banns Plus"}</div>
          </div>
        </div>
        <button className="round-btn" aria-label="사이드바 닫기" onClick={p.onClose}>
          <IconChevronsLeft />
        </button>
      </div>

      <nav className="side-nav">
        <button className={p.view === "tasks" ? "is-active" : ""} onClick={p.onTasks}>
          <IconAlarm /> 예약 작업
        </button>
        <button className={p.view === "companions" || p.view === "companion" ? "is-active" : ""} onClick={p.onCompanions}>
          <IconUsers /> 컴패니언
        </button>
      </nav>

      <div className="side-list">
        {pinned.length > 0 && (
          <section>
            <button className="group-head" onClick={() => setPinnedOpen((o) => !o)} aria-expanded={pinnedOpen}>
              고정됨 <IconChevron size={16} className={pinnedOpen ? "" : "rot"} />
            </button>
            {pinnedOpen && <ul>{pinned.map(item)}</ul>}
          </section>
        )}
        <section>
          <button className="group-head" onClick={() => setAllOpen((o) => !o)} aria-expanded={allOpen}>
            대화 <IconChevron size={16} className={allOpen ? "" : "rot"} />
          </button>
          {allOpen && <ul>{rest.map(item)}</ul>}
          {q && pinned.length + rest.length === 0 && <p className="side-empty">“{q}”와 맞는 대화가 없어요</p>}
        </section>
      </div>

      <div className="side-foot">
        <label className="search">
          <IconSearch size={18} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="검색" aria-label="대화 검색" />
        </label>
        <button className="round-btn" aria-label="설정" onClick={p.onSettings}>
          <IconGear />
        </button>
        <button className="round-btn" aria-label="새 대화" onClick={p.onNew}>
          <IconCompose />
        </button>
      </div>
    </aside>
  );
}
