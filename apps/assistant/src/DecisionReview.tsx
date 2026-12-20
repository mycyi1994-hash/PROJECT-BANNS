import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "./app-context";
import { locale, t } from "./i18n";
import { IconClock, IconPlus, IconTrash } from "./icons";
import { multiUser, remote } from "./night/client";
import { call } from "./server";
import { Sheet, SheetHead } from "./ui";

export type Decision = { id: number; thesis: string; test: string; outcome: string; created: number; due: number; reviewed: number | null };
type Change = { action: "plan"; thesis: string; test: string; minutes: number }
  | { action: "review"; id: number; outcome: string } | { action: "delete"; id: number };
export const DECISION_KEY = "banns.decisions.v1";
const date = (when: number) => new Date(when).toLocaleString(locale(), {month:"short", day:"numeric", hour:"2-digit", minute:"2-digit"});

export function reviewPrompt(d: Decision) {
  return t(
    `매매 결정을 함께 복기해 줘. 당시 판단은 “${d.thesis}”, 생각을 바꿀 조건은 “${d.test}”였어. 이후 관찰한 점은 “${d.outcome}”이야. 결과와 당시 판단 과정을 구분하고 내 투자 기준과 비교해 줘.`,
    `Review my decision. My thesis was “${d.thesis}”. I would reconsider if “${d.test}”. I later observed “${d.outcome}”. Separate the outcome from the decision process and compare it with my principles.`);
}

export function useDecisions(enabled: boolean) {
  const [items, set] = useState<Decision[]>([]);
  const [now, tick] = useState(Date.now);
  const [error, fail] = useState(false);
  const seq = useRef(0);
  const update = useCallback(async (change?: Change) => {
    if (!enabled) return;
    const n = ++seq.current;
    const at = Date.now();
    try {
      let rows: Decision[];
      if (multiUser) rows = (await call<{items: Decision[]}>("me/reflections", change)).items;
      else {
        if (remote) return;
        rows = JSON.parse(localStorage.getItem(DECISION_KEY) ?? "[]");
        if (!Array.isArray(rows)) throw Error("records");
        if (change?.action === "plan") {
          if (rows.length >= 200) throw Error("limit");
          rows.push({ id: at, thesis: change.thesis, test: change.test, outcome: "", reviewed: null, created: at, due: at + change.minutes*60000 });
        } else if (change?.action === "delete") rows = rows.filter(d => d.id !== change.id);
        else if (change?.action === "review") {
          const item = rows.find(d => d.id === change.id && d.reviewed === null);
          if (!item) throw Error("changed");
          item.outcome = change.outcome;
          item.reviewed = at;
        }
        if (change) localStorage.setItem(DECISION_KEY, JSON.stringify(rows));
      }
      if (seq.current === n) {
        set(rows.sort((a,b) => Number(!!a.reviewed) - Number(!!b.reviewed) || (a.reviewed ? b.reviewed! - a.reviewed : a.due - b.due)));
        tick(Date.now());
        fail(false);
      }
    } catch (e) {
      if (seq.current === n) fail(true);
      if (change) throw e;
    }
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    void update();
    const refresh = () => { if (!document.hidden) void update(); };
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(() => tick(Date.now()), 15000);
    return () => { ++seq.current; window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [enabled, update]);
  const [seed, edit] = useState<{thesis: string; item?: Decision}>();
  const due = items.filter(d => !d.reviewed && d.due <= now);
  return { items, now, due, update, error, seed, edit };
}
type Book = ReturnType<typeof useDecisions>;

export function ReviewSheet({ book, close, saved }: { book: Book; close: () => void; saved: () => void }) {
  const item = book.seed?.item;
  const [thesis, write] = useState(book.seed?.thesis.slice(0,400) || "");
  const [test, condition] = useState("");
  const [outcome, result] = useState("");
  const [minutes, delay] = useState(60);
  const [busy, wait] = useState(false);
  const [failed, error] = useState(false);
  const title = item ? t("판단 복기", "Review decision") : t("판단 기록", "Log a decision");
  return <Sheet label={title} onClose={close}>
    <SheetHead title={title} onClose={close}/>
    <form className="principle-editor decision-editor" onSubmit={async e => {
      e.preventDefault();
      if (busy) return;
      wait(true);
      try {
        if (item) await book.update({action:"review", id:item.id, outcome:outcome.trim()});
        else await book.update({action:"plan", thesis:thesis.trim(), test:test.trim(), minutes});
        saved();
      } catch { error(true); wait(false); }
    }}>
      {item ? <>
        <p>{date(item.created)} · {item.thesis}</p>
        <p>{t("생각을 바꿀 조건", "Reconsider if")} · {item.test}</p>
        <label>{t("실제로 어떤 일이 있었나요?", "What actually happened?")}
          <textarea autoFocus required value={outcome} onChange={e => result(e.target.value)} rows={3} maxLength={400}
            placeholder={t("당시 알 수 있었던 사실과 나중에 알게 된 점을 나눠 보세요.", "Separate what you knew then from what you learned later.")}/></label>
      </> : <>
        <label>{t("지금의 판단과 근거", "My thesis and evidence")}
          <textarea required value={thesis} onChange={e => write(e.target.value)} rows={3} maxLength={400}/></label>
        <label>{t("생각을 바꿀 조건", "Reconsider if")}
          <textarea required value={test} onChange={e => condition(e.target.value)} rows={2} maxLength={400}
            placeholder={t("예: 종가가 이전 범위 안으로 돌아오면", "e.g. The candle closes back inside the range")}/></label>
        <label>{t("다시 볼 때", "Review after")}
          <select value={minutes} onChange={e => delay(Number(e.target.value))}>
            {[0,10,60,1440,10080].map((v,i) => <option key={v} value={v}>{[
              t("지금", "Now"), t("10분 뒤","10 minutes"), t("1시간 뒤","1 hour"),t("하루 뒤","1 day"),t("일주일 뒤","1 week")][i]}</option>)}
          </select></label>
      </>}
      <p>{t("내 기록에 대화와 별도로 저장해요. 복기할 때가 되면 앱 홈에 표시해요.", "Stored separately in Records. A reminder appears on Home when due.")}</p>
      {failed && <p role="alert">{t("저장하지 못했어요. 연결과 기록 개수(최대 200개)를 확인해 주세요.", "Could not save. Check your connection and the 200 entry limit.")}</p>}
      <button className="btn is-yellow wide" disabled={busy || !(item ? outcome.trim() : thesis.trim() && test.trim())}>{item ? t("복기 저장","Save review") : t("기록하기","Save decision")}</button>
    </form>
  </Sheet>;
}

export function ReviewList({ book }: { book: Book }) {
  const { ask, toast } = useApp();
  return <section>
    <div className="records-head"><h2>{t("판단과 복기", "Decisions")}</h2>
      <button onClick={() => book.edit({thesis:""})}><IconPlus size={17}/>{t("판단 기록","Log a decision")}</button>
    </div>
    {book.error ? <button onClick={() => void book.update()}>{t("기록 다시 불러오기","Reload decisions")}</button> :
      !book.items.length && <p>{t("지금의 근거와 생각을 바꿀 조건을 적어 두고, 나중에 실제 결과와 비교해 보세요.", "Capture your reasoning and what would change your mind. Compare it with the outcome later.")}</p>}
    {book.items.map(d => <article className="decision" key={d.id}>
      <header><IconClock size={16}/>{d.reviewed ? t("복기 완료","Reviewed") : d.due <= book.now ? t("복기할 시간","Review due") : t("복기 예정","Revisit")} · {date(d.reviewed || d.due)}
        <button aria-label={t("판단 삭제","Delete decision")} onClick={async () => {
          if (!confirm(t("이 판단과 복기 기록을 지울까요?", "Delete this decision and review?"))) return;
          try { await book.update({action:"delete",id:d.id}); }
          catch { toast(t("삭제하지 못했어요.", "Could not delete.")); }
        }}><IconTrash size={17}/></button>
      </header>
      <b>{d.thesis}</b><p>{t("생각을 바꿀 조건", "Reconsider if")} · {d.test}</p>
      {d.reviewed ? <><p>{t("실제 결과", "Outcome")} · {d.outcome}</p>
        <button className="btn is-soft" onClick={() => ask(reviewPrompt(d))}>{t("반스와 복기 대화 시작","Discuss my review")}</button></> :
        <button className="btn is-soft" onClick={() => book.edit({thesis:d.thesis,item:d})}>{t("결과 남기기","Record outcome")}</button>}
    </article>)}
  </section>;
}
