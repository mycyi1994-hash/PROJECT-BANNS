import { Character } from "../Character";
import { useBack } from "../back";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { useLeave } from "../ui";
import { IconLock, IconMic, IconSpeaker, IconArrowUp } from "../icons";
import { t } from "../i18n";
import { RiskTrace } from "./RiskTrace";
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
  const [practice, setPractice] = useState(false);
  const [pinError, setPinError] = useState(false);
  const needCode = !demo || practice;
  const current = !stale && s.health === "ok" ? s.current : undefined;
  const input = useRef<HTMLInputElement>(null);
  const [pin, setPin] = useState(""),
    [query, setQuery] = useState("");
  const [line, setLine] = useState(""),
    [mine, setMine] = useState(""),
    [speaking, setSpeaking] = useState(false);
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
          size={stage === "talk" ? 62 : stage === "verify" ? 92 : 176}
          color="#fcd535"
          talking={speech.playing}
          listening={stage === "ringing"}
        />
        <h2>{stage === "talk" && current && s.mode !== "rehearsal"
          ? t("청산가까지 거리", "Gap to liquidation") + " · " + t("기준 ", "Limit ") + s.rule.threshold + "%"
          : "Banns"}</h2>
        {stage === "talk" ? (
          !current ? (
            <div role="alert">{t("최신 값 확인 불가 · 거래소를 확인하세요", "Reading unavailable · check exchange")}</div>
          ) : incident && s.mode !== "rehearsal" ? (
            <RiskTrace r={incident} current={current} />
          ) : (
            <p className="nw-dist"><b>{distanceText(current)}</b><span>{t("청산가까지 남은 거리", "left to liquidation")}</span></p>
          )
        ) : (
          <span className="nw-private"><IconLock size={15} />{t("확인 전에는 계좌 정보를 읽지 않아요", "Account details stay private until confirmed")}</span>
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
        <form className="nw-verify" onSubmit={(e) => {
          e.preventDefault();
          if (pressed || stale || (needCode && pin.length !== 4)) return;
          if (practice && pin !== "4826") {
            setPinError(true);
            setPin("");
            input.current?.focus();
            return;
          }
          setPressed("verify");
          void act({ type: "verify", id, code: demo ? "" : pin }).then((ok) => {
            if (!ok) {
              setPressed("");
              input.current?.focus();
            }
          });
          setPin("");
        }}>
          <h3>{needCode ? t("통화 번호 네 자리", "Four-digit call number") : t("통화로 들으시겠어요?", "Hear the alert on this call?")}</h3>
          <p id="call-guide">{demo
            ? practice
              ? t("연습 번호 4826을 입력하세요. 실제 번호는 전화로만 들려요.", "Enter 4826 to practise. Real codes are spoken only on the phone.")
              : t("모의 계좌로 체험해요. 실제 통화에서는 전화로 들은 네 자리를 앱에 입력해요.", "Sample account. On a real call, enter the four digits you hear into this app.")
            : t("전화에서 들은 숫자만 여기에 입력하세요. 상대방에게 읽어 주지 마세요.", "Enter the number you hear here. Never read a code back to a caller.")}</p>
          {needCode && (
            <input
              ref={input}
              autoComplete="off"
              aria-label={t("통화 번호", "Call number")}
              aria-describedby="call-guide"
              aria-invalid={pinError || !!error}
              type="password"
              inputMode="numeric"
              required
              pattern="[0-9]{4}"
              placeholder="····"
              value={pin}
              onChange={(e) => {
                setPinError(false);
                setPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 4));
              }}
            />
          )}
          {pinError && <p role="alert">{t("연습 번호가 달라요. 다시 입력해 주세요.", "Incorrect practice code. Try again.")}</p>}
          {error && <p role="alert">{error}</p>}
          <button className="btn wide is-yellow" disabled={!!pressed || stale || (needCode && pin.length !== 4)}>
            <IconLock size={16} />
            {needCode ? t("이번 통화 확인", "Confirm this call") : t("네, 들을게요", "Yes, go ahead")}
          </button>
          <button type="button" className="nw-screen" disabled={!!pressed}
            onClick={() => {
              setPressed("screen");
              void act({ type: "screen", id }).then(ok => ok ? openScreen() : setPressed(""));
            }}>
            {t("전화 끊고 화면으로 보기", "End call and read in app")}
          </button>
          {demo && (
            <button type="button" className="nw-practice" disabled={!!pressed} onClick={() => {
              setPractice(!practice);
              setPin("");
              setPinError(false);
              if (!practice) requestAnimationFrame(() => input.current?.focus());
            }}>{practice ? t("간편 체험으로 돌아가기", "Back to quick demo") : t("네 자리 번호 입력 연습", "Practise entering a code")}</button>
          )}
        </form>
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
                    t("내 포지션은?", "My position?"),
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
          <p>{s.rule.arm === "fixed" ? t("고정 안내입니다. 앱에서 아래 두 질문에 답해 주세요.", "Fixed alert. Answer both questions below.") : t("화면을 내려놓고 전화로 “지금은?” 또는 “아까보다 가까워졌어?”라고 물어보세요.", "You can put the screen down. Ask “How about now?” or “Closer than before?” on the phone.")}</p>
        ))}
      {stage === "talk" && (demo || s.mode === "rehearsal") && typeof v.sample === "object" && (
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
      {stage === "talk" && incident?.acknowledged && incident.recalled === undefined && !line.startsWith(t("확인했어요", "Acknowledged")) && (
        <p className="nw-acked" role="status">
          {t(
            "확인했어요. 감시는 계속돼요. 더 가까워져서 1% 안으로 들어오면 한 번 더 전화해요.",
            "Acknowledged. The watch keeps going. If it gets closer, inside 1%, I'll call once more.",
          )}
        </p>
      )}
      {((stage !== "verify" && error) || stale) && <p role="alert">{stale ? t("최신 상태 확인 불가", "Fresh status unavailable") : error}</p>}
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
