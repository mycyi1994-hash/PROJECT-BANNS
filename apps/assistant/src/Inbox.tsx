import { useEffect, useRef, useState } from "react";
import { useApp } from "./app-context";
import { IconAlert, IconBell, IconCheck, IconList, IconShieldX, IconShield, IconSnow, IconTrend } from "./icons";
import { ago, t, tx } from "./i18n";
import { markInboxSeen, useInbox, type Notice, type NoticeKind } from "./inbox";
import { useStore } from "./store";
import { Chips, Empty } from "./ui";

type Filter = "all" | NoticeKind;

const icon = (n: Notice) =>
  n.kind === "report" ? (
    <IconList size={17} />
  ) : n.kind === "market" ? (
    n.tone === "warn" ? (
      <IconAlert size={17} />
    ) : (
      <IconTrend size={17} />
    )
  ) : n.tone === "down" ? (
    <IconShieldX size={17} />
  ) : n.tone === "warn" ? (
    <IconSnow size={17} />
  ) : n.tone === "up" ? (
    <IconCheck size={17} />
  ) : (
    <IconShield size={17} />
  );

export function Inbox() {
  const s = useStore();
  const { go, ask } = useApp();
  const { notices, seen } = useInbox();
  const [filter, setFilter] = useState<Filter>("all");
  // Keep the unread marks visible for this visit; they clear the next time the page opens.
  const seenAtOpen = useRef(seen);
  useEffect(() => {
    const id = window.setTimeout(markInboxSeen, 1200);
    return () => window.clearTimeout(id);
  }, []);

  const list = notices.filter((n) => filter === "all" || n.kind === filter);
  const fresh = list.filter((n) => n.at > seenAtOpen.current);
  const older = list.filter((n) => n.at <= seenAtOpen.current);

  const row = (n: Notice, isNew: boolean) => (
    <li key={n.id}>
      <button
        className={`notice${isNew ? " is-new" : ""}`}
        onClick={() => {
          if (n.ask) ask(tx(n.ask));
          else if (n.to) go(n.to);
        }}
      >
        <span className={`notice-icon is-${n.tone}`}>{icon(n)}</span>
        <span className="row-text">
          <b>{tx(n.title)}</b>
        </span>
        <span className="notice-when">{ago(n.at, s.now)}</span>
      </button>
    </li>
  );

  return (
    <div className="page">
      <Chips
        label={t("종류", "Kind")}
        value={filter}
        onChange={setFilter}
        options={[
          ["all", t("전체", "All")],
          ["security", t("보안", "Security")],
          ["market", t("시장", "Market")],
          ["money", t("돈", "Money")],
          ["report", t("리포트", "Reports")],
        ]}
      />
      {list.length === 0 && (
        <Empty title={t("알림 없음", "No notifications")}>
          <IconBell size={22} />
        </Empty>
      )}
      {fresh.length > 0 && (
        <section className="section">
          <h2 className="section-title">{t(`새 알림 ${fresh.length}`, `${fresh.length} new`)}</h2>
          <ul className="rows">{fresh.map((n) => row(n, true))}</ul>
        </section>
      )}
      {older.length > 0 && (
        <section className="section">
          <h2 className="section-title">{t("이전", "Earlier")}</h2>
          <ul className="rows">{older.map((n) => row(n, false))}</ul>
        </section>
      )}
    </div>
  );
}

/** Bell with an unread dot, for the top bar and the home greeting. */
export function BellButton({ className = "round-btn" }: { className?: string }) {
  const { go } = useApp();
  const { unread } = useInbox();
  return (
    <button className={`${className} bell`} aria-label={unread ? t(`알림 ${unread}개`, `${unread} notifications`) : t("알림", "Notifications")} onClick={() => go("inbox")}>
      <IconBell />
      {unread > 0 && <i className="bell-dot">{unread > 9 ? "9+" : unread}</i>}
    </button>
  );
}
