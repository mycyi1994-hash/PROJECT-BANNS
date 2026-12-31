import { useEffect, useRef } from "react";
import { useApp, type View } from "./app-context";
import { IconCheck, IconX } from "./icons";
import { t, type Bi } from "./i18n";
import { useStore } from "./store";

const KEY = "banns.tour.v1";

export function tourSeen() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return true;
  }
}
export function markTourSeen() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* keep going */
  }
}

export function resetTour() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
}

type Step = {
  title: Bi;
  /** A screen to open when the step starts. */
  go?: View;
  /** A message to send when the step starts. */
  ask?: Bi;
  /** What the visitor is invited to do. Ticks itself off when they do it. */
  task?: { label: Bi; kind: "approved" | "blocked" | "rule" };
};

// Three tabs, three stops. The vault and the attack lab stay in the side menu, out of the first look.
const STEPS: Step[] = [
  { title: ["대화에서 내 가설과 반대 근거를 함께 검토해요", "Talk through your thesis and its strongest counterargument"], go: "chat" },
  { title: ["에이전트에서 공개 시세를 확인하거나 감시를 맡겨요", "Check market evidence or set up a watch in Agent"], go: "overview" },
  { title: ["내 기록에서 투자 기준을 남기고 대화를 이어가요", "Save principles and resume conversations in Records"], go: "records" },
];

export const TOUR_STEPS = STEPS.length;

/** A walkthrough that drives the real app: each step opens a screen or sends a real message. */
export function Tour({ step, onStep, onEnd }: { step: number; onStep: (n: number) => void; onEnd: () => void }) {
  const app = useApp();
  const s = useStore();
  const x = STEPS[step];
  const startedAt = useRef(Date.now());
  const ran = useRef(-1);

  useEffect(() => {
    if (ran.current === step) return;
    ran.current = step;
    startedAt.current = Date.now();
    if (x.go) app.go(x.go);
    if (x.ask) app.ask(t(x.ask[0], x.ask[1]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const done = x.task ? s.activity.some((a) => a.kind === x.task!.kind && a.at >= startedAt.current) : false;
  const last = step === STEPS.length - 1;

  return (
    <div className="tour" role="dialog" aria-label={t("둘러보기", "Tour")}>
      <div className="tour-top">
        <div className="tour-dots" aria-hidden="true">
          {STEPS.map((_, i) => (
            <i key={i} className={i < step ? "is-done" : i === step ? "is-now" : ""} />
          ))}
        </div>
        <button className="tour-x" aria-label={t("둘러보기 닫기", "Close tour")} onClick={onEnd}>
          <IconX size={16} />
        </button>
      </div>
      <div className="tour-main">
        <b>{t(x.title[0], x.title[1])}</b>
        {step > 0 && !last && (
          <button className="tour-back" onClick={() => onStep(step - 1)}>
            {t("이전", "Back")}
          </button>
        )}
        <button className={`tour-next${!x.task || done ? " is-ready" : ""}`} onClick={() => (last ? onEnd() : onStep(step + 1))}>
          {last ? t("시작하기", "Start") : x.task && !done ? t("건너뛰기", "Skip") : t("다음", "Next")}
        </button>
      </div>
      {x.task && (
        <div className={`tour-task${done ? " is-done" : ""}`}>
          <i>{done && <IconCheck size={12} />}</i>
          {t(x.task.label[0], x.task.label[1])}
        </div>
      )}
    </div>
  );
}
