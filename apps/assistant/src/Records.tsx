import { useState } from "react";
import { t, tx, locale } from "./i18n";
import type { Conversation } from "./model";
import { IconPlus, IconTrash } from "./icons";
import { Sheet, SheetHead } from "./ui";
import { multiUser, remote } from "./night/client";

export type Principle = { id: number; body: string; created: number };
export const NOTE_KEY = "banns.principles.v1";
export type HistoryRow = { thread: string; role: "user" | "assistant"; at: number; body: string };

export function conversationsFrom(rows: HistoryRow[]): Conversation[] {
  const threads = new Map<string, Conversation>();
  rows.forEach(({ thread, body, at, role }, i) => {
    if (!thread) return;
    const conversation: Conversation = threads.get(thread) ?? { id: thread, at, title: body.slice(0, 32), messages: [] };
    conversation.at = at;
    conversation.messages.push({ id: thread + "-" + i, role, text: body });
    threads.set(thread, conversation);
  });
  return Array.from(threads.values()).sort((a,b) => b.at - a.at);
}

export function NoteEditor({ seed, save, close }: {
  seed: Partial<Principle>; save: (text: string, id?: number) => Promise<void>; close: () => void;
}) {
  const [body, change] = useState(seed.body?.slice(0, 300) ?? "");
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  const label = t("내 기준으로 저장", "Save as principle");
  return <Sheet label={label} onClose={close}>
    <SheetHead title={label} onClose={close}/>
    <form className="principle-editor" onSubmit={async e => {
      e.preventDefault();
      if (busy || body.trim().length < 2 || body.length > 300) return;
      wait(true);
      try { await save(body.trim(), seed.id); close(); }
      catch { fail(true); wait(false); }
    }}>
      <p>{multiUser ? t("저장하면 이후 AI 대화에 이 기준이 함께 전달돼요.", "Saved principles are shared with the AI in future chats.") :
        t("이 브라우저에 저장하고 다음 대화에 참고해요.", "Saved in this browser for future conversations.")}</p>
      <textarea value={body} rows={4} autoFocus aria-label={t("나의 투자 기준", "My principle")} maxLength={300}
        placeholder={t("예: 돌파를 판단할 때는 종가를 확인한다", "e.g. Check the close before calling a breakout")} onChange={e => change(e.target.value)}/>
      <small>{body.length}/300</small>
      {error && <p role="alert">{t("저장하지 못했어요.", "Could not save.")}</p>}
      <button className="btn is-yellow wide" disabled={busy || body.trim().length < 2 || body.length > 300}>{t("저장", "Save")}</button>
    </form>
  </Sheet>;
}

export function Records({ decisions, notes, edit, remove, chats, open, canSave }: {
  decisions: React.ReactNode; notes: Principle[]; edit: (n: Partial<Principle>) => void; remove: (id: number) => void;
  chats: Conversation[]; open: (id: string) => void; canSave: boolean;
}) {
  return <div className="page records">
    {decisions}
    <section>
      <div className="records-head"><h2>{t("기준", "Principles")}</h2>
        {canSave && <button aria-label={t("기준 추가", "Add principle")} onClick={() => edit({})}><IconPlus size={20}/></button>}</div>
      {!notes.length && <p>{t("없음", "None")}</p>}
      {notes.slice().reverse().map(n => <div className="my-rule" key={n.id}>
        <button onClick={() => edit(n)}>{n.body}</button>
        <button aria-label={t("기준 삭제", "Delete principle")} onClick={() => {
          if (window.confirm(t("이 기준을 지울까요?", "Delete this principle?"))) remove(n.id);
        }}><IconTrash size={18}/></button>
      </div>)}
    </section>
    <section>
      <h2>{t("대화", "Chats")}</h2>
      {remote && !multiUser && <p>{t("이 창을 닫으면 사라져요.", "Gone when this window closes.")}</p>}
      {!chats.length && <p>{t("없음", "None")}</p>}
      {chats.map(c => <button className="record-row" key={c.id} onClick={() => open(c.id)}>
        <b>{tx(c.title)}</b><small>{new Date(c.at).toLocaleDateString(locale(), { month: "short", day: "numeric" })}</small></button>)}
    </section>
  </div>;
}
