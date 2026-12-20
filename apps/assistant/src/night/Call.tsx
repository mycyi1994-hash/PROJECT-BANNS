import { Character } from "../Character";
import { useBack } from "../back";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { useLeave } from "../ui";
import { IconLock, IconMic, IconSpeaker, IconArrowUp } from "../icons";
import { t } from "../i18n";
import { Quiz } from "./Activity";
import { useSpeech } from "../speech";
import { DEMO_MARK, demoLiq, type View } from "@banns/watch/session";

// The sample mark moves 1% toward liquidation during a demo call.
const moved = (side?: "LONG" | "SHORT", base = DEMO_MARK) => Math.round(base * (side === "SHORT" ? 1.01 : 0.99));
import { opening } from "@banns/watch/voice";
import { distanceText } from "@banns/watch/engine";
import { type Act } from "./client";

export function VoiceInput({ receive }: { receive: (text: string) => void }) {
  const speech = useSpeech();
  const [on, setOn] = useState(false),
    [failed, setFailed] = useState(false);
  const end = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      end.current?.();
    },
    [],
  );
  const stop = () => {
    end.current?.();
    end.current = null;
    setOn(false);
  };
  const start = () => {
    if (on) return stop();
    window.speechSynthesis?.cancel();
    setOn(true);
    setFailed(false);
    const fail = () => {
      setOn(false);
      setFailed(true);
    };
    end.current = speech.listen(
      (value, final) => {
        if (final && value.trim()) {
          stop();
          receive(value);
        }
      },
      () => setOn(false),
      fail,
    );
    if (!end.current) fail();
  };
  return (
    <>
      <button
        className={"nw-icon " + (on ? "listening" : "")}
        type="button"
        aria-label={t("음성 입력", "Voice input")}
        aria-pressed={on}
        onClick={start}
      >
        <IconMic size={20} />
      </button>
      {failed && (
        <small role="status" className="nw-mic-error">
          {t("음성 인식 불가 · 직접 입력하세요", "Mic unavailable · type instead")}
        </small>
      )}
    </>
  );
}
function Handset() {
  return (
    <svg viewBox="0 0 24 24" width="25" height="25" fill="currentColor" aria-hidden>
      <path d="M6.8 2.6 10 7.3c.4.7.2 1.5-.3 1.9L8 10.7a14 14 0 0 0 5.4 5.4l1.5-1.7c.5-.6 1.3-.7 1.9-.3l4.6 3.1a1.4 1.4 0 0 1 .4 2L20 21.4c-.7.8-1.7 1-2.8.8C9.3 20.4 3.6 14.7 1.8 6.8c-.2-1.1.1-2.1.8-2.8l2.2-1.8c.7-.5 1.5-.3 2 .4Z" />
    </svg>
  );
}
type Props = { v: View; act: Act; ask: (text: string, id: number) => Promise<string>; error: string; stale: boolean };
export function Call({ v, act, ask, error, stale }: Props) {
  const { id, stage } = v.call!,
    s = v.state,
    demo = s.mode === "demo";
  const incident = s.records.find((r) => r.id === id);
  const [pin, setPin] = useState(""),
    [query, setQuery] = useState("");
  const [line, setLine] = useState(""),
    [mine, setMine] = useState(""),
    [speaking, setSpeaking] = useState(false);
  const [audible, setAudible] = useState(true);
  // One press per stage: a double tap on "받기" must not send a second, stale pickup.
  const [pressed, setPressed] = useState("");
  const once = (key: string, run: () => void) => {
    if (pressed === key) return;
    setPressed(key);
    run();
  };
  const box = useRef<HTMLDialogElement>(null);
  // Declared before the effect that closes the dialog, so the copy left behind is still open and can slide away.
  useLeave(box, 220);
  const turn = useRef(0);
  const speech = useSpeech();
  // A modal dialog lives in the top layer, outside its CSS containing block.
  // Match the real phone frame even when rotating or opening the keyboard.
  useLayoutEffect(() => {
    const current = box.current!;
    const device = current.closest<HTMLElement>(".device")!;
    const fit = () => {
      const rect = device.getBoundingClientRect();
      Object.assign(current.style, {
        left: rect.left + "px",
        top: rect.top + "px",
        width: rect.width + "px",
        height: rect.height + "px",
        borderRadius: rect.width >= 600 ? "28px" : getComputedStyle(device).borderRadius,
      });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(device);
    window.addEventListener("resize", fit);
    current.showModal();
    return () => {
      window.removeEventListener("resize", fit);
      observer.disconnect();
      current.close();
      turn.current++;
    };
  }, []);
  useEffect(() => {
    if (stage === "talk" && demo) {
      const msg = opening(s, s.now, incident);
      setLine(msg);
      if (audible) speech.say("greeting", msg);
    }
  }, [stage]);
  async function send(q: string) {
    if (!q.trim() || stale) return;
    const seq = ++turn.current;
    setMine(q.trim());
    setQuery("");
    setSpeaking(true);
    speech.stop();
    try {
      const result = await ask(q.trim(), id);
      if (seq === turn.current) {
        setLine(result);
        if (audible) speech.say("answer", result);
      }
    } catch {
      if (seq === turn.current) setLine(t("현재 값을 가져오지 못했어요.", "No current reading available."));
    } finally {
      if (seq === turn.current) setSpeaking(false);
    }
  }
  const end = () => {
    speech.stop();
    void act({ type: "hangup", id });
  };
  useBack(true, end);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.scrollTop = 0;
    el.focus({ preventScroll: true });
  }, [stage]);
  return (
    <dialog
      className={"nw nw-call is-" + stage}
      tabIndex={-1}
      ref={box}
      aria-label={stage === "ringing" ? t("Banns 전화 · 감시 기준 도달", "Banns is calling · watch limit reached") : t("Banns 통화 중", "Banns call")}
      onCancel={(e) => {
        e.preventDefault();
        end();
      }}
    >
      <div className="nw-row nw-call-head">
        <span className="nw-kicker">
          {demo
            ? t("모의 통화", "Simulated call")
            : s.mode === "rehearsal"
              ? t("훈련 전화", "Phone drill")
              : t("실제 전화", "Live call")}
        </span>
        {demo && speech.canSpeak && (
          <button
            aria-label={t("음성 재생", "Speak replies")}
            className={"nw-icon " + (audible ? "enabled" : "")}
            aria-pressed={audible}
            onClick={() => {
              speech.stop();
              setAudible(!audible);
            }}
          >
            <IconSpeaker size={19} />
          </button>
        )}
      </div>
      <div className="nw-caller">
        <Character
          size={stage === "talk" ? 62 : 176}
          color="#8f86ff"
          talking={speech.playing}
          listening={stage === "ringing"}
        />
        <h2>Banns</h2>
        {/* One number first. A real call shows account numbers only after the four-digit check. */}
        {stale || (stage === "talk" && !s.current) ? (
          <div role="alert">{t("최신 값 확인 불가 · 거래소를 확인하세요", "Reading unavailable · check exchange")}</div>
        ) : (demo || stage === "talk") && s.current ? (
          <p className="nw-dist">
            <b>{distanceText(s.current)}</b>
            <span>{t("청산가까지 남은 거리", "left to liquidation")}</span>
          </p>
        ) : (
          <p className="nw-dist">
            <b>{s.rule.threshold}%</b>
            <span>{t("정한 기준 안으로 들어왔어요", "inside your limit")}</span>
          </p>
        )}
      </div>
      {stage === "ringing" && (
        <>
          <p>
            {demo
              ? t("설정한 기준에 도달했어요.", "Your watch limit was reached.")
              : t("등록된 휴대전화로 발신 중", "Calling your registered phone")}
          </p>
          <div className="nw-actions">
            <button className="nw-phone reject" onClick={end}>
              <Handset />
              {t("거절", "Decline")}
            </button>
            {demo && (
              <button className="nw-phone" disabled={pressed === "pickup"} onClick={() => once("pickup", () => void act({ type: "pickup", id }).then((ok) => ok || setPressed("")))}>
                <Handset />
                {t("받기", "Answer")}
              </button>
            )}
          </div>
        </>
      )}
      {stage === "verify" && (
        <>
          <p>
            {demo
              ? t(
                  "설정한 기준에 도달했어요. 이 모의 통화에서 계좌 내용을 들으시겠어요?",
                  "Your limit was reached. Share the sample account for this call?",
                )
              : t(
                  "전화에서 들린 네 자리 통화 번호를 입력하세요. 계좌 정보는 확인한 뒤에만 안내해요.",
                  "Enter the four digits spoken on this call to access account details.",
                )}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (pressed === "verify:" + pin) return;
              setPressed("verify:" + pin);
              void act({ type: "verify", id, code: pin }).then((ok) => ok || setPressed(""));
              setPin("");
            }}
          >
            {!demo && (
              <input
                autoComplete="off"
                aria-label={t("통화 번호", "Call number")}
                inputMode="numeric"
                required
                pattern="[0-9]{4}"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                maxLength={4}
              />
            )}
            <button className="btn wide is-yellow" disabled={stale}>
              <IconLock size={16} />
              {demo ? t("네, 들을게요", "Yes, go ahead") : t("이번 통화 확인", "Confirm this call")}
            </button>
          </form>
        </>
      )}
      {stage === "talk" &&
        (demo ? (
          <>
            <div className={"nw-bars" + (speech.playing ? " is-playing" : "")} aria-hidden="true">
              {[9, 21, 13, 28, 37, 17, 23, 11, 29, 16, 9].map((h, i) => (
                <i key={i} style={{ height: h, animationDelay: i * -0.13 + "s" }} />
              ))}
            </div>
            {mine && <p className="nw-mine">{mine}</p>}
            <div className="nw-reply" aria-live="polite">
              {stale ? t("최신 값 확인 불가", "Reading unavailable") : speaking ? t("확인 중…", "Checking…") : line}
            </div>
            {s.rule.arm === "dialog" && (
              <>
                <div className="nw-options">
                  {[
                    t("왜 전화했어?", "Why call?"),
                    t("지금은?", "How about now?"),
                    t("정리해 줘", "Close it"),
                  ].map((x) => (
                    <button key={x} onClick={() => void send(x)}>
                      {x}
                    </button>
                  ))}
                </div>
                <form
                  className="nw-input"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send(query);
                  }}
                >
                  <VoiceInput receive={(q) => void send(q)} />
                  <input
                    aria-label={t("통화 질문", "Call question")}
                    placeholder={t("질문하기", "Ask Banns")}
                    value={query}
                    maxLength={300}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <button className="nw-icon" disabled={!query.trim()} aria-label={t("보내기", "Send")}>
                    <IconArrowUp size={18} />
                  </button>
                </form>
              </>
            )}
            {!speech.canSpeak && (
              <small>{t("이 브라우저에서는 자막으로 대화해요.", "Speech unavailable. Captions enabled.")}</small>
            )}
          </>
        ) : (
          <p>{s.rule.arm === "fixed" ? t("고정 안내입니다. 앱에서 아래 두 질문에 답해 주세요.", "Fixed alert. Answer both questions below.") : t("본인 확인 완료. 전화로 대화하세요.", "Call confirmed. Speak on your phone.")}</p>
        ))}
      {stage === "talk" && (demo || s.mode === "rehearsal") && typeof v.sample === "object" && (
        <button
          className="nw-move"
          onClick={() =>
            void act({
              type: "simulate",
              status: "ok",
              mark: moved(s.current?.side, v.base),
              liq: s.current?.liq ?? demoLiq(2, v.base),
              side: s.current?.side ?? "LONG",
            })
          }
        >
          {s.current?.mark === moved(s.current?.side, v.base)
            ? t("모의 표시가격 변경됨", "Sample mark updated")
            : t("모의 표시가격 변경", "Move sample mark")}{" "}
          · {moved(s.current?.side, v.base).toLocaleString("en-US")}
        </button>
      )}
      {stage === "talk" && s.mode === "rehearsal" && incident?.before && s.current && !stale && (
        <Quiz s={s} act={act} r={incident} />
      )}
      {stage === "talk" && incident?.acknowledged && incident.recalled === undefined && !line.startsWith(t("확인했어요", "Acknowledged")) && (
        <p className="nw-acked" role="status">
          {t(
            "확인했어요. 감시는 계속돼요. 더 가까워져서 1% 안으로 들어오면 한 번 더 전화해요.",
            "Acknowledged. The watch keeps going. If it gets closer, inside 1%, I'll call once more.",
          )}
        </p>
      )}
      {(error || stale) && <p role="alert">{stale ? t("최신 상태 확인 불가", "Fresh status unavailable") : error}</p>}
      {stage !== "ringing" && (
        <div className="nw-actions">
          <button className="nw-phone reject" onClick={end}>
            <Handset />
            {t("그냥 끊기", "Hang up")}
          </button>
          {stage === "talk" && s.open === id && !incident?.acknowledged && (
            <button
              className="nw-phone"
              disabled={pressed === "ack"}
              onClick={() =>
                once("ack", () => {
                  // Same as saying "알겠어": acknowledged, then the call ends by itself.
                  void act({ type: "ack", id }).then((ok) => {
                    if (ok) window.setTimeout(() => box.current?.open && end(), 1500);
                    else setPressed("");
                  });
                })
              }
            >
              {t("확인하고 끊기", "Confirm & end")}
            </button>
          )}
        </div>
      )}
    </dialog>
  );
}
