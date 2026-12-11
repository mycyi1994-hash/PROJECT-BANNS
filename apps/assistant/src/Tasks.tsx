import { useState } from "react";
import { IconAlarm, IconPlus, IconTrash, IconTrend, IconClock } from "./icons";
import { t, tx } from "./i18n";
import { uid, type Task } from "./model";
import { useStore } from "./store";
import { Empty, Toggle } from "./ui";

const icon = (k: Task["kind"]) => (k === "price" ? <IconTrend size={18} /> : k === "event" ? <IconAlarm size={18} /> : <IconClock size={18} />);

export function TasksPage() {
  const s = useStore();
  const [draft, setDraft] = useState("");
  const add = (title: string) => {
    const price = /\d/.test(title) && /(넘|돌파|아래|이하|cross|above|below|hits?)/i.test(title);
    s.setTasks((ts) => [
      {
        id: uid(),
        title,
        schedule: price ? ["조건 충족 시", "When the condition is met"] : ["매일 오전 9:00", "Every day 9:00 AM"],
        next: price ? ["감시 중", "Watching"] : ["내일 오전 9:00", "Tomorrow 9:00 AM"],
        on: true,
        kind: price ? "price" : "time",
      },
      ...ts,
    ]);
  };
  const ideas = [t("매일 아침 9시에 환율 알려줘", "Tell me the FX rate every morning at 9"), t("ETH 3,000달러 아래로 가면 알려줘", "Alert me if ETH drops below $3,000"), t("금요일마다 이번 주 손익 정리해줘", "Sum up my P&L every Friday")];
  return (
    <div className="page">
      <div className="page-head">
        <h1>{t("먼저 말 걸 일", "Things I will bring up")}</h1>
        <p className="muted">{t("정해진 시간이나 조건이 되면 Banns가 먼저 알려드려요.", "When the time or the condition comes, Banns speaks first.")}</p>
      </div>
      <form
        className="rule-input"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          add(draft.trim());
          setDraft("");
        }}
      >
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t("예: 매일 아침 9시에 환율 알려줘", "e.g. Tell me the FX rate at 9 AM")} aria-label={t("새 작업", "New task")} />
        <button className="send-btn" type="submit" disabled={!draft.trim()} aria-label={t("추가", "Add")}>
          <IconPlus size={18} />
        </button>
      </form>
      <div className="idea-chips">
        {ideas.map((x) => (
          <button key={x} onClick={() => add(x)}>
            {x}
          </button>
        ))}
      </div>
      {!s.tasks.length && <Empty title={t("예약된 일이 없어요", "Nothing scheduled")} sub={t("위에 말로 적으면 바로 예약돼요.", "Type it above and it is scheduled.")} />}
      <ul className="task-list">
        {s.tasks.map((x) => (
          <li key={x.id} className={x.on ? "" : "is-off"}>
            <span className="task-icon">{icon(x.kind)}</span>
            <div className="task-main">
              <div className="task-title">{tx(x.title)}</div>
              <div className="task-sub">
                {tx(x.schedule)} · {tx(x.next)}
              </div>
            </div>
            <button className="icon-btn" aria-label={t(`${tx(x.title)} 삭제`, `Delete ${tx(x.title)}`)} onClick={() => s.setTasks((ts) => ts.filter((y) => y.id !== x.id))}>
              <IconTrash size={18} />
            </button>
            <Toggle on={x.on} onChange={() => s.setTasks((ts) => ts.map((y) => (y.id === x.id ? { ...y, on: !y.on } : y)))} label={t(`${tx(x.title)} 켜기`, `Turn on ${tx(x.title)}`)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
