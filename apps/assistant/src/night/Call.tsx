import { Character } from "../Character";
import { useBack } from "../back";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { useLeave } from "../ui";
import { IconCheck, IconList, IconLock, IconMic, IconSpeaker, IconArrowUp } from "../icons";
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
type Props = { openScreen: () => void; v: View; act: Act; ask: (text: string, id: number) => Promise<string>; error: string; stale: boolean };
export function Call({ openScreen, v, act, ask, error, stale }: Props) {
  const { id, stage } = v.call!,
    s = v.state,
    demo = s.mode === "demo";
  const incident = s.records.find((r) => r.id === id);
  const nextMark = moved(incident?.trigger.side, incident?.trigger.mark ?? v.base);
  const current = !stale && s.health === "ok" ? s.current : undefined;
  const input = useRef<HTMLInputElement>(null);
  const [pin, setPin] = useState(""),
    [query, setQuery] = useState("");
  const [line, setLine] = useState(""),
    [mine, setMine] = useState(""),
    [speaking, setSpeaking] = useState(false);
  // The microphone is the way to ask; typing takes its place only where it cannot be used.
  const [hearing, setHearing] = useState(false),
    [typing, setTyping] = useState(false);
  const deaf = useRef<(() => void) | null>(null);
  useEffect(() => () => deaf.current?.(), []);
  const [audible, setAudible] = useState(true);
  // One press per stage: a double tap on "받기" must not send a second, stale pickup.
  const [pressed, setPressed] = useState("");
  useEffect(() => setPressed(""), [stage]);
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
      // The gap is the headline already, so a first call only needs its reason written out.
      setLine(s.rule.arm === "dialog" && s.current && incident && incident.recalled === undefined
        ? t(`기준 ${s.rule.threshold}% 안으로 들어왔어요.`, `Inside your ${s.rule.threshold}% limit.`) : msg);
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
  const hush = () => {
    deaf.current?.();
    deaf.current = null;
    setHearing(false);
  };
  const talk = () => {
    if (hearing) return hush();
    speech.stop();
    setMine("");
    setHearing(true);
    const fail = () => {
      hush();
      setTyping(true);
    };
    deaf.current = speech.listen((said, final) => {
      setMine(said);
      if (final && said.trim()) {
        hush();
        void send(said);
      }
    }, hush, fail);
    if (!deaf.current) fail();
  };
  const end = () => {
    hush();
    speech.stop();
    void act({ type: "hangup", id });
  };
  const confirm = (code: string) => {
    setPressed("verify");
    void act({ type: "verify", id, code }).then((ok) => {
      if (!ok) {
        setPressed("");
        input.current?.focus();
      }
    });
  };
  useBack(true, end);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.scrollTop = 0;
    (input.current ?? el).focus({ preventScroll: true });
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
          plain
          size={stage === "ringing" ? 150 : 120}
          color="#fcd535"
          talking={speech.playing}
          listening={hearing}
        />
        {stage !== "talk" ? <h2>Banns</h2> : !current ? (
          <div role="alert">{t("최신 값 확인 불가 · 거래소를 확인하세요", "Reading unavailable · check exchange")}</div>
        ) : (
          <p className="nw-dist"><b>{distanceText(current)}</b><span>{t("BTC 청산가까지", "BTC to liquidation")}</span></p>
        )}
      </div>
      {stage === "ringing" && (
        <>
          <p>
            {demo
              ? t("감시 기준 도달", "Watch limit reached")
              : t("휴대전화로 거는 중", "Calling your phone")}
          </p>
          <div className="nw-actions">
            <button className="nw-phone reject" onClick={end}>
              <i><Handset /></i>
              {t("거절", "Decline")}
            </button>
            {demo && (
              <button className="nw-phone" disabled={pressed === "pickup"} onClick={() => once("pickup", () => void act({ type: "pickup", id }).then((ok) => ok || setPressed("")))}>
                <i><Handset /></i>
                {t("받기", "Answer")}
              </button>
            )}
          </div>
        </>
      )}
      {stage === "verify" && (
        demo ? <p className="nw-ask">{t("지금 들으시겠어요?", "Hear it now?")}</p> :
        <form className="nw-verify" onSubmit={(e) => {
          e.preventDefault();
          if (pressed || stale || pin.length !== 4) return;
          confirm(pin);
          setPin("");
        }}>
          <h3>{t("통화 번호 네 자리", "Four-digit call number")}</h3>
          <p id="call-guide">{t("전화에서 들은 숫자만 입력하세요. 상대방에게 읽어 주지 마세요.", "Enter only the number you hear. Never read a code back to a caller.")}</p>
          <input
            ref={input}
            autoComplete="off"
            aria-label={t("통화 번호", "Call number")}
            aria-describedby="call-guide"
            aria-invalid={!!error}
            type="password"
            inputMode="numeric"
            required
            pattern="[0-9]{4}"
            placeholder="····"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
          />
          {error && <p role="alert">{error}</p>}
          <button className="btn wide is-yellow" disabled={!!pressed || stale || pin.length !== 4}>
            {t("이번 통화 확인", "Confirm this call")}
          </button>
          <span className="nw-private"><IconLock size={15} />{t("확인 전에는 계좌를 읽지 않아요", "Private until you confirm")}</span>
        </form>
      )}
      {stage === "talk" &&
        (demo ? (
          <>
            <div className={"nw-reply" + (hearing || speaking ? " is-mine" : "")} aria-live="polite">
              {stale ? t("최신 값 확인 불가", "Reading unavailable")
                : hearing || speaking ? mine || t("“지금은?”이라고 물어보세요", "Ask “How about now?”") : line}
            </div>
            {typing && s.rule.arm === "dialog" && (
              <form
                className="nw-input"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(query);
                }}
              >
                <input
                  autoFocus
                  aria-label={t("통화 질문", "Call question")}
                  placeholder={t("지금은?", "How about now?")}
                  value={query}
                  maxLength={300}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <button className="nw-icon" disabled={!query.trim()} aria-label={t("보내기", "Send")}>
                  <IconArrowUp size={18} />
                </button>
              </form>
            )}
          </>
        ) : (
          <p>{s.rule.arm === "fixed" ? t("고정 안내입니다. 앱에서 아래 두 질문에 답해 주세요.", "Fixed alert. Answer both questions below.") : t("전화로 “지금은?”이라고 물어보세요.", "Ask “How about now?” on the phone.")}</p>
        ))}
      {stage === "talk" && s.mode === "rehearsal" && typeof v.sample === "object" && (
        <button
          className="nw-move"
          disabled={s.current?.mark === nextMark}
          onClick={() =>
            void act({
              type: "simulate",
              status: "ok",
              mark: nextMark,
              size: s.current?.size,
              leverage: s.current?.leverage,
              entry: s.current?.entry,
              liq: s.current?.liq ?? demoLiq(2, v.base),
              side: s.current?.side ?? "LONG",
            })
          }
        >
          {s.current?.mark === nextMark
            ? t("모의 표시가격 변경됨", "Sample mark updated")
            : t("모의 표시가격 변경", "Move sample mark")}{" "}
          · {nextMark.toLocaleString("en-US")}
        </button>
      )}
      {stage === "talk" && s.mode === "rehearsal" && incident?.before && s.current && !stale && (
        <Quiz s={s} act={act} r={incident} />
      )}
      {((stage !== "verify" && error) || stale) && <p role="alert">{stale ? t("최신 상태 확인 불가", "Fresh status unavailable") : error}</p>}
      {stage !== "ringing" && (
        <div className="nw-actions">
          <button className="nw-phone reject" onClick={end}>
            <i><Handset /></i>
            {t("끊기", "Hang up")}
          </button>
          {stage === "verify" && <button className="nw-phone is-plain" aria-label={t("끊고 화면으로 보기", "End and read in app")} disabled={!!pressed}
            onClick={() => {
              setPressed("screen");
              void act({ type: "screen", id }).then((ok) => ok ? openScreen() : setPressed(""));
            }}>
            <i><IconList size={26} /></i>
            {t("화면", "App")}
          </button>}
          {stage === "verify" && demo && <button className="nw-phone" disabled={!!pressed || stale} onClick={() => confirm("")}>
            <i><IconCheck size={28} /></i>
            {t("듣기", "Listen")}
          </button>}
          {stage === "talk" && demo && s.rule.arm === "dialog" && !typing && <button className={"nw-phone is-mic" + (hearing ? " is-hearing" : "")} aria-pressed={hearing} disabled={stale || speaking} onClick={talk}>
            <i><IconMic size={28} /></i>
            {t("말하기", "Talk")}
          </button>}
          {stage === "talk" && s.open === id && !incident?.acknowledged && (
            <button
              className="nw-phone"
              aria-label={t("확인하고 끊기", "Confirm & end")}
              disabled={pressed === "ack"}
              onClick={() =>
                once("ack", () => {
                  // Same as saying "알겠어": acknowledged, then the call ends by itself.
                  void act({ type: "ack", id }).then((ok) => {
                    if (!ok) return setPressed("");
                    hush();
                    turn.current++;
                    setSpeaking(false);
                    setLine(t("확인했어요. 1% 안으로 들어오면 다시 전화해요.", "Got it. I'll call again inside 1%."));
                    window.setTimeout(() => box.current?.open && end(), 1500);
                  });
                })
              }
            >
              <i><IconCheck size={28} /></i>
              {t("확인", "Confirm")}
            </button>
          )}
        </div>
      )}
    </dialog>
  );
}
