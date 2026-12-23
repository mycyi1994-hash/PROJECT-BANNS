import { useState } from "react";
import { t, tx, locale } from "./i18n";
import type { Conversation } from "./model";
import { unpackCharts } from "@banns/agent/market";
import { IconPlus, IconTrash } from "./icons";
import { Segmented, Sheet, SheetHead } from "./ui";
import { ReviewList, type Book } from "./DecisionReview";
import { multiUser, remote } from "./night/client";
import { useApp } from "./app-context";
import { TradeList } from "./Wallet";
import { useWallet } from "./wallet-aster";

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
      <p>{multiUser ? t("다음 대화부터 AI에 함께 전달돼요.", "Shared with the AI in future chats.") :
        t("이 브라우저에 저장돼요.", "Saved in this browser.")}</p>
      <textarea value={body} rows={4} autoFocus aria-label={t("나의 투자 기준", "My principle")} maxLength={300}
        placeholder={t("예: 돌파를 판단할 때는 종가를 확인한다", "e.g. Check the close before calling a breakout")} onChange={e => change(e.target.value)}/>
      <small>{body.length}/300</small>
      {error && <p role="alert">{t("저장하지 못했어요.", "Could not save.")}</p>}
      <button className="btn is-yellow wide" disabled={busy || body.trim().length < 2 || body.length > 300}>{t("저장", "Save")}</button>
    </form>
  </Sheet>;
}

type Shelf = "trades" | "decisions" | "notes" | "chats";

export function Records({ book, notes, edit, remove, chats, open, canSave }: {
  book: Book; notes: Principle[]; edit: (n: Partial<Principle>) => void; remove: (id: number) => void;
  chats: Conversation[]; open: (id: string) => void; canSave: boolean;
}) {
  const [picked, pick] = useState<Shelf>();
  // Opens on what needs a look, then on whatever has something in it.
  const shelf = picked ?? (canSave && book.items.length ? "decisions" : notes.length ? "notes" : chats.length || !canSave ? "chats" : "decisions");
  const { talk } = useApp();
  const { funded } = useWallet();
  // An empty shelf says what it is for, and offers the first one.
  const none = (what: string, label: string, first: () => void) => <div className="records-none">
    <p>{what}</p><button className="btn is-yellow" onClick={first}>{label}</button>
  </div>;
  return <div className="page records">
    <div className="records-head">
      <Segmented<Shelf> label={t("기록 종류", "Records")} value={shelf} onChange={pick} options={[
        ...(funded ? [["trades", t("매매", "Trades")] as [Shelf, string]] : []),
        ...(canSave ? [["decisions", t("판단", "Decisions")] as [Shelf, string]] : []), ["notes", t("기준", "Principles")], ["chats", t("대화", "Chats")]]}/>
      {canSave && shelf !== "chats" && shelf !== "trades" && <button onClick={() => (shelf === "notes" ? edit({}) : book.edit({ thesis: "" }))}
        aria-label={shelf === "notes" ? t("기준 추가", "Add principle") : t("판단 기록", "Log a decision")}><IconPlus size={22}/></button>}
    </div>
    <section key={shelf}>
      {shelf === "trades" && <TradeList />}
      {shelf === "decisions" && (book.items.length || book.error ? <ReviewList book={book}/> : none(
        t("들어가기 전에 이유를 적어 두면, 나중에 제가 어떻게 됐는지 물어볼게요.", "Write down why before you go in, and I'll ask you later how it went."),
        t("판단 적기", "Log a decision"), () => book.edit({ thesis: "" })))}
      {shelf === "notes" && (notes.length ? notes.slice().reverse().map(n => <div className="my-rule" key={n.id}>
        <button onClick={() => edit(n)}>{n.body}</button>
        <button aria-label={t("기준 삭제", "Delete principle")} onClick={() => {
          if (window.confirm(t("이 기준을 지울까요?", "Delete this principle?"))) remove(n.id);
        }}><IconTrash size={18}/></button>
      </div>) : none(
        t("지키고 싶은 기준을 적어 두면, 얘기할 때 제가 기억하고 있을게요.", "Write down a rule you want to keep, and I'll remember it when we talk."),
        t("기준 적기", "Add a rule"), () => edit({})))}
      {shelf === "chats" && <>
        {remote && !multiUser && <p>{t("이 창을 닫으면 사라져요.", "Gone when this window closes.")}</p>}
        {chats.length ? chats.map(c => <button className="record-row" key={c.id} onClick={() => open(c.id)}>
          <b>{tx(c.title)}</b><small>{new Date(c.at).toLocaleDateString(locale(), { month: "short", day: "numeric" })}</small></button>) : none(
          t("반스와 나눈 얘기가 여기 남아요.", "What you talk about with Banns stays here."), t("얘기하기", "Talk"), talk)}
      </>}
    </section>
  </div>;
}
