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
  {
    title: ["홈: 어젯밤에 무슨 일이 있었는지", "Home: what happened last night"],
    go: "overview",
  },
  {
    title: ["대화: 주문 전에 질문 세 개로 같이 정리", "Talk: three questions before you trade"],
    go: "chat",
    ask: ["BTC 들어갈까 고민 중이야. 주문하기 전에 같이 짚어 줘.", "I'm thinking about buying BTC. Talk it through with me before I place the order."],
  },
  {
    title: ["감시: 자는 동안 청산가에 가까워지면 전화", "Watch: a call if you near liquidation while you sleep"],
    go: "watch",
  },
  {
    title: ["끝. 금고와 실험 기능은 왼쪽 메뉴에 있어요", "Done. The vault and lab are in the side menu"],
    go: "overview",
  },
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
