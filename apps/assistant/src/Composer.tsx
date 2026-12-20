import { Character } from "./Character";
import { useEffect, useRef, useState } from "react";
import {
  IconArrowUp,
  IconBack15,
  IconFwd15,
  IconInfo,
  IconMic,
  IconMicOff,
  IconPause,
  IconPlay,
  IconSpeaker,
  IconStop,
  IconWave,
  IconX,
} from "./icons";
import { t } from "./i18n";
import { fmtTime, type Speech } from "./speech";

export function Player({ speech }: { speech: Speech }) {
  if (!speech.currentId) return null;
  return (
    <div className="player" role="group" aria-label={t("읽어주기", "Read aloud")}>
      <button aria-label={speech.playing ? t("일시정지", "Pause") : t("재생", "Play")} onClick={speech.playing ? speech.pause : speech.resume}>
        {speech.playing ? <IconPause size={18} /> : <IconPlay size={18} />}
      </button>
      <button aria-label={t("15초 뒤로", "Back 15 seconds")} onClick={() => speech.skip(-15)}>
        <IconBack15 size={20} />
      </button>
      <button aria-label={t("15초 앞으로", "Forward 15 seconds")} onClick={() => speech.skip(15)}>
        <IconFwd15 size={20} />
      </button>
      <button className="rate" aria-label={t("재생 속도", "Playback speed")} onClick={speech.cycleRate}>
        {speech.rate}x
      </button>
      <span className="time">{fmtTime(speech.elapsed)}</span>
      <button aria-label={t("닫기", "Close")} onClick={speech.stop}>
        <IconX size={18} />
      </button>
    </div>
  );
}

type ComposerProps = {
  dark: boolean;
  busy: boolean;
  speech: Speech;
  onSend: (text: string) => void;
  onStop: () => void;
  onVoice: () => void;
  /** Text put in the box for the user to read, edit and send themselves (`n` changes on every new draft). */
  draft?: { text: string; n: number };
};

export function Composer(p: ComposerProps) {
  const [text, setText] = useState("");
  // A suggestion was put in the box: say so, since nothing is sent until the user sends it.
  const [hint, setHint] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!p.draft) return;
    setText(p.draft.text);
    setHint(true);
    ref.current?.focus();
  }, [p.draft]);
  useEffect(() => {
    if (!text.trim()) setHint(false);
  }, [text]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const submit = () => {
    if (!text.trim() || p.busy) return;
    p.onSend(text);
    setText("");
    setHint(false);
  };

  return (
    <div className="composer-wrap">
      <Player speech={p.speech} />
      {hint && (
        <div className="draft-hint" role="status">
          <IconInfo size={15} />
          <span>{t("제안을 입력창에 넣었어요. 고칠 곳이 있으면 고치고 보내세요.", "Suggestion added below. Edit it if needed, then send.")}</span>
          <button aria-label={t("안내 닫기", "Dismiss")} onClick={() => setHint(false)}>
            <IconX size={14} />
          </button>
        </div>
      )}
      <div className={`composer${p.dark ? " is-dark" : ""}`}>
        <textarea
          ref={ref}
          rows={1}
          value={text}
          maxLength={2000}
          placeholder={t("반스에게 편하게 이야기해 보세요", "Share what you’re thinking…")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          aria-label={t("메시지", "Message")}
        />
        <div className="composer-row">
          <span className="brand-sign"><i/> Banns</span>
          <span className="grow" />
          {p.busy ? (
            <button className="send-btn" aria-label={t("중지", "Stop")} onClick={p.onStop}>
              <IconStop size={16} />
            </button>
          ) : text.trim() ? (
            <button className="send-btn" aria-label={t("보내기", "Send")} onClick={submit}>
              <IconArrowUp size={18} />
            </button>
          ) : (
            <button className="send-btn" aria-label={t("말하기", "Talk")} onClick={p.onVoice}>
              <IconWave size={19} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

type VoiceProps = {
  speech: Speech;
  busy: boolean;
  onUtterance: (text: string) => void;
  onSend: (text: string) => void;
  onExit: () => void;
};

export function VoiceDock(p: VoiceProps) {
  const [muted, setMuted] = useState(false);
  const [heard, setHeard] = useState("");
  const [text, setText] = useState("");
  const [confirmVoice, confirm] = useState(false);
  const confirmRef = useRef(false);
  const [micError, setMicError] = useState(false);
  useEffect(() => {
    const hideMic = () => { if (document.hidden) setMuted(true); };
    document.addEventListener("visibilitychange", hideMic);
    return () => document.removeEventListener("visibilitychange", hideMic);
  }, []);
  const speaking = p.speech.playing;
  const listening = !muted && !p.busy && !speaking && !micError && !text;

  // Never fabricate a command when microphone access fails.
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!listening) return;
    let cancelled = false;
    const fail = () => { if (!cancelled) setMicError(true); };
    let committed = false;
    const stopFn = p.speech.listen(
      (said, final) => {
        if (cancelled) return;
        if (committed) return;
        setHeard(said);
        if (final && said.trim()) {
          committed = true;
          setHeard("");
          if (confirmRef.current) setText(said);
          else p.onUtterance(said);
        }
      },
      () => {
        // Silence ended the session: listen again.
        if (!cancelled && !committed) { setHeard(""); setRound((r) => r + 1); }
      },
      fail,
    );
    if (!stopFn) fail();
    return () => {
      cancelled = true;
      stopFn?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening, round]);

  const speakingNow = speaking && !p.speech.preparing;
  const status = text ? t("확인하고 보내세요", "Review and send")
    : micError ? t("마이크를 사용할 수 없어요. 직접 입력해 주세요.", "Mic unavailable. Type instead.")
    : p.busy ? t("생각하는 중", "Thinking")
    : p.speech.preparing ? t("답변을 음성으로 바꾸는 중", "Preparing audio")
    : speakingNow ? t("말하는 중", "Speaking")
    : muted ? t("마이크 꺼짐", "Mic off")
    : p.speech.processing ? t("음성을 글로 옮기는 중", "Transcribing")
    : heard || (p.speech.local ? t("말씀하세요 · 기기에서 인식", "Go ahead · Local voice") : t("말씀하세요", "Go ahead"));

  return (
    <div className="composer-wrap">
      <div className={`voice-status${listening && !p.speech.processing ? " is-listening" : ""}${speakingNow ? " is-speaking" : ""}`}>
        <span className="bars" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
        <span>{status}</span>
      </div>
      {p.speech.speakerError && <div role="alert" className="voice-status">{t("음성 재생에 실패했어요. 답변은 대화창에서 볼 수 있어요.", "Audio unavailable. Read the answer in chat.")}</div>}
      <div className="voice-controls">
        <Character color="#fcd535" size={54} listening={listening && !p.speech.processing} talking={speakingNow}/>
        {speaking && <button className="pill-btn" aria-label={t("말 끊기", "Interrupt")} onClick={p.speech.stop}><IconStop size={17}/></button>}
        <button
          className={`pill-btn${muted ? " is-alert" : ""}`}
          aria-label={micError ? t("마이크 다시 시도", "Retry mic") : muted ? t("마이크 켜기", "Unmute") : t("마이크 끄기", "Mute")}
          aria-pressed={muted}
          onClick={() => { setMicError(false); setMuted(micError ? false : !muted); }}
        >
          {muted ? <IconMicOff /> : <IconMic />}
        </button>
        <button
          className={`pill-btn${p.speech.speakerOn ? "" : " is-off"}`}
          aria-label={p.speech.speakerOn ? t("스피커 끄기", "Speaker off") : t("스피커 켜기", "Speaker on")}
          onClick={() => {
            if (p.speech.speakerOn) p.speech.stop();
            p.speech.setSpeakerOn(!p.speech.speakerOn);
          }}
        >
          <IconSpeaker />
        </button>
      </div>
      <label className="voice-confirm">
        <input type="checkbox" checked={confirmVoice} onChange={e => {
          confirmRef.current = e.target.checked; confirm(e.target.checked);
        }}/>
        {t("보내기 전에 인식한 문장 확인", "Check transcript before sending")}
      </label>
      <div className="composer composer-voice">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (!p.busy && e.key === "Enter" && text.trim() && !e.nativeEvent.isComposing) {
              p.onSend(text);
              setText("");
            }
          }}
          maxLength={2000}
          placeholder={t("메시지", "Message")}
          aria-label={t("메시지", "Message")}
        />
        {text.trim() && <button className="send-btn" disabled={p.busy} aria-label={t("보내기", "Send")} onClick={() => { p.onSend(text); setText(""); }}><IconArrowUp size={18}/></button>}
        <button className="speak-btn" onClick={p.onExit}>
          <IconStop size={14} /> {t("종료", "End")}
        </button>
      </div>
    </div>
  );
}
