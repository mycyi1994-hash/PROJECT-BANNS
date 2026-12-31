import { Brand } from "./desk/workspaceShell";
import { ArrowLeft } from "lucide-react";
import { useApp, type View } from "./app-context";
import { t, tx } from "./i18n";
import { IconGear, IconList, IconMenu, IconGrid, IconPlus, IconWave } from "./icons";
import type { Conversation } from "./model";

export function DesktopRail({
  home,
  menu,
  recent,
  resume,
  start,
  active,
}: {
  home: () => void;
  menu: () => void;
  recent: Conversation[];
  resume: (id: string) => void;
  start: () => void;
  active: string | null;
}) {
  const { go, view } = useApp();
  const items: [View, string, typeof IconList][] = [
    ["chat", t("대화", "Talk"), IconWave],
    ["overview", t("에이전트", "Agent"), IconGrid],
    ["records", t("내 기록", "Records"), IconList],
  ];
  return (
    <aside className="desk-rail">
      <button className="brand" onClick={home} aria-label={t("팀 홈", "Team home")}>
        <Brand />
        BANNS
      </button>
      <button className="new-talk" onClick={start}>
        <IconPlus size={19} />
        {t("새 대화", "New chat")}
      </button>
      <nav>
        <button onClick={home}>
          <ArrowLeft size={18} />
          {t("워크스페이스", "Workspace")}
        </button>
        {items.map(([id, label, Icon]) => (
          <button key={id} aria-current={view === id ? "page" : undefined} onClick={() => go(id)}>
            <Icon size={20} />
            {label}
          </button>
        ))}
      </nav>
      {recent.length > 0 && (
        <div className="rail-history">
          <h2>{t("최근 대화", "Recent chats")}</h2>
          {recent.slice(0, 5).map((c) => (
            <button
              key={c.id}
              aria-current={(active === c.id && view === "chat") || undefined}
              onClick={() => resume(c.id)}
            >
              <span>{tx(c.title)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="rail-foot">
        <button onClick={() => go("settings")}>
          <IconGear size={18} />
          {t("설정", "Settings")}
        </button>
        <button onClick={menu}>
          <IconMenu size={18} />
          {t("전체 메뉴", "All tools")}
        </button>
      </div>
    </aside>
  );
}
