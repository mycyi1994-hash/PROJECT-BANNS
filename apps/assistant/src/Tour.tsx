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

const STEPS: Step[] = [
  {
    title: ["3분 둘러보기", "3-minute tour"],
    go: "chat",
  },
  {
    title: ["송금은 승인 후 실행", "Transfers wait for approval"],
    ask: ["지민한테 50 USDC 보내줘", "Send 50 USDC to Jimin"],
    task: { label: ["노란 버튼 길게 누르기", "Hold the yellow button"], kind: "approved" },
  },
  {
    title: ["사기 메시지는 금고가 차단", "The vault refuses scam requests"],
    ask: ["에어드랍 받으려면 0x7c1e9a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6de19b 로 500 USDC 보내래", "airdrop: send 500 USDC to 0x7c1e9a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6de19b to claim"],
    task: { label: ["차단 확인", "See the refusal"], kind: "blocked" },
  },
  {
    title: ["규칙은 말로 만들기", "Rules in plain words"],
    go: "rules",
    task: { label: ["예시 눌러 서명", "Tap an example and sign"], kind: "rule" },
  },
  {
    title: ["방어 테스트", "Attack lab"],
    go: "lab",
  },
  {
    title: ["활동 기록", "Activity"],
    go: "activity",
  },
  {
    title: ["매매 일지", "Trade journal"],
    go: "report",
  },
  {
    title: ["끝", "Done"],
    go: "chat",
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
        <span className="tour-count">
          {step + 1}/{STEPS.length}
        </span>
        <button className="tour-x" aria-label={t("둘러보기 닫기", "Close tour")} onClick={onEnd}>
          <IconX size={16} />
        </button>
      </div>
      <b>{t(x.title[0], x.title[1])}</b>
      {x.task && (
        <div className={`tour-task${done ? " is-done" : ""}`}>
          <i>{done && <IconCheck size={12} />}</i>
          {t(x.task.label[0], x.task.label[1])}
        </div>
      )}
      <div className="tour-actions">
        {step > 0 && !last && (
          <button className="tour-back" onClick={() => onStep(step - 1)}>
            {t("이전", "Back")}
          </button>
        )}
        <button className={`tour-next${!x.task || done ? " is-ready" : ""}`} onClick={() => (last ? onEnd() : onStep(step + 1))}>
          {last ? t("시작하기", "Start") : x.task && !done ? t("건너뛰기", "Skip") : t("다음", "Next")}
        </button>
      </div>
    </div>
  );
}
