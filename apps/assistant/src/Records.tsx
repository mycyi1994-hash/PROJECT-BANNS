import { useState } from "react";
import { t } from "./i18n";
import { Character } from "./Character";
import type { Conversation } from "./model";
import { unpackCharts } from "@banns/agent/market";
import { IconPlus, IconTrash } from "./icons";
import { Segmented, Sheet, SheetHead } from "./ui";
import { ReviewList, type Book } from "./DecisionReview";

export type Principle = { id: number; body: string; created: number };
export const NOTE_KEY = "banns.principles.v1";
export type HistoryRow = { thread: string; role: "user" | "assistant"; at: number; body: string };

export function conversationsFrom(rows: HistoryRow[]): Conversation[] {
  const threads = new Map<string, Conversation>();
  rows.forEach(({ thread, body, at, role }, i) => {
    if (!thread) return;
    const conversation: Conversation = threads.get(thread) ?? { id: thread, at, title: body.slice(0, 32), messages: [] };
    conversation.at = at;
    const { text, charts } = role === "assistant" ? unpackCharts(body) : { text: body, charts: [] };
    conversation.messages.push({ id: thread + "-" + i, role, text, ...(charts.length ? { cards: charts.map(c => ({ type: "chart" as const, ...c })) } : {}) });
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
      <textarea value={body} rows={4} autoFocus aria-label={t("나의 투자 기준", "My principle")} maxLength={300}
        placeholder={t("예: 돌파를 판단할 때는 종가를 확인한다", "e.g. Check the close before calling a breakout")} onChange={e => change(e.target.value)}/>
      {error && <p role="alert">{t("저장하지 못했어요.", "Could not save.")}</p>}
      <button className="btn is-yellow wide" disabled={busy || body.trim().length < 2 || body.length > 300}>{t("저장", "Save")}</button>
    </form>
  </Sheet>;
}

type Shelf = "decisions" | "notes";

export function Records({ book, notes, edit, remove, canSave }: {
  book: Book; notes: Principle[]; edit: (n: Partial<Principle>) => void; remove: (id: number) => void; canSave: boolean;
}) {
  const [picked, pick] = useState<Shelf>();
  // Opens on what needs a look, then on whatever has something in it.
  const shelf = picked ?? (book.items.length || !notes.length ? "decisions" : "notes");
  const add = () => (shelf === "notes" ? edit({}) : book.edit({ thesis: "" }));
  const label = shelf === "notes" ? t("기준 적기", "Add a rule") : t("판단 적기", "Log a decision");
  const some = shelf === "notes" ? notes.length > 0 : book.items.length > 0 || book.error;
  return <div className="page records">
    <div className="records-head">
      <Segmented<Shelf> label={t("기록 종류", "Records")} value={shelf} onChange={pick} options={[["decisions", t("판단", "Decisions")], ["notes", t("기준", "Principles")]]}/>
      {canSave && some && <button onClick={add} aria-label={label}><IconPlus size={22}/></button>}
    </div>
    {some ? <section key={shelf}>
      {shelf === "decisions" ? <ReviewList book={book}/> : notes.slice().reverse().map(n => <div className="my-rule" key={n.id}>
        <button onClick={() => edit(n)}>{n.body}</button>
        <button aria-label={t("기준 삭제", "Delete principle")} onClick={() => {
          if (window.confirm(t("이 기준을 지울까요?", "Delete this principle?"))) remove(n.id);
        }}><IconTrash size={18}/></button>
      </div>)}
    </section> : <div className="records-none"><Character plain size={96} color="#fcd535"/>
      <h2>{shelf === "notes" ? t("지키고 싶은 기준이 있나요?", "A rule you want to keep?") : t("지금 어떻게 보고 있어요?", "How do you see it now?")}</h2>
      {canSave && <button className="btn is-yellow" onClick={add}>{label}</button>}
    </div>}
  </div>;
}
