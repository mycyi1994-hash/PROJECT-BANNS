import { useEffect, useRef, useState } from "react";
import {
  IconArrowUp,
  IconBack15,
  IconBulb,
  IconClip,
  IconFwd15,
  IconGear,
  IconMic,
  IconMicOff,
  IconPause,
  IconPlay,
  IconSmile,
  IconSpeaker,
  IconStop,
  IconVideo,
  IconWave,
  IconX,
} from "./icons";
import { fmtTime, type Speech } from "./speech";

export function Player({ speech }: { speech: Speech }) {
  if (!speech.currentId) return null;
  return (
    <div className="player" role="group" aria-label="읽어주기">
      <button aria-label={speech.playing ? "일시정지" : "재생"} onClick={speech.playing ? speech.pause : speech.resume}>
        {speech.playing ? <IconPause size={18} /> : <IconPlay size={18} />}
      </button>
      <button aria-label="15초 뒤로" onClick={() => speech.skip(-15)}>
        <IconBack15 size={20} />
      </button>
      <button aria-label="15초 앞으로" onClick={() => speech.skip(15)}>
        <IconFwd15 size={20} />
      </button>
      <button className="rate" aria-label="재생 속도" onClick={speech.cycleRate}>
        {speech.rate}x
      </button>
      <span className="time">{fmtTime(speech.elapsed)}</span>
      <button aria-label="닫기" onClick={speech.stop}>
        <IconX size={18} />
      </button>
    </div>
  );
}

type ComposerProps = {
  dark: boolean;
  expert: boolean;
  busy: boolean;
  speech: Speech;
  onToggleExpert: () => void;
  onSend: (t: string) => void;
  onStop: () => void;
  onVoice: () => void;
  onAttach: () => void;
};

export function Composer(p: ComposerProps) {
  const [text, setText] = useState("");
  const [dictating, setDictating] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const stopDictation = useRef<(() => void) | null>(null);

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
  };

  const dictate = () => {
    if (dictating) {
      stopDictation.current?.();
      setDictating(false);
      return;
    }
    const stopFn = p.speech.listen(
      (t) => setText(t),
      () => setDictating(false),
    );
    if (stopFn) {
      stopDictation.current = stopFn;
      setDictating(true);
    } else {
      setText("오늘 밤 중요한 경제 일정 알려줘");
    }
  };

  return (
    <div className="composer-wrap">
      <Player speech={p.speech} />
      <div className={`composer${p.dark ? " is-dark" : ""}`}>
        <textarea
          ref={ref}
          rows={1}
          value={text}
          placeholder={dictating ? "듣고 있어요…" : "무엇이든 물어보세요"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          aria-label="메시지"
        />
        <div className="composer-row">
          <button className="icon-btn" aria-label="파일 첨부" onClick={p.onAttach}>
            <IconClip size={19} />
          </button>
          <button className={`chip${p.expert ? " is-on" : ""}`} onClick={p.onToggleExpert} aria-pressed={p.expert}>
            <IconBulb size={17} /> 전문가
          </button>
          <span className="grow" />
          <button
            className={`icon-btn${dictating ? " is-rec" : ""}`}
            aria-label={dictating ? "받아쓰기 중지" : "받아쓰기"}
            onClick={dictate}
          >
            <IconMic size={19} />
          </button>
          {p.busy ? (
            <button className="send-btn" aria-label="중지" onClick={p.onStop}>
              <IconStop size={16} />
            </button>
          ) : text.trim() ? (
            <button className="send-btn" aria-label="보내기" onClick={submit}>
              <IconArrowUp size={18} />
            </button>
          ) : (
            <button className="speak-btn" onClick={p.onVoice}>
              <IconWave size={17} /> 말하기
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
  onUtterance: (t: string) => void;
  onSend: (t: string) => void;
  onExit: () => void;
};

const DEMO_UTTERANCES = ["오늘 밤 중요한 일정 있어?", "금리 인하가 뭔지 쉽게 설명해줘", "내 매매 습관 분석해줘"];

export function VoiceDock(p: VoiceProps) {
  const [muted, setMuted] = useState(false);
  const [heard, setHeard] = useState("");
  const [text, setText] = useState("");
  const demoIdx = useRef(0);
  const speaking = p.speech.playing;
  const listening = !muted && !p.busy && !speaking;

  // Listen whenever it is the user's turn. Real recognition where the browser allows it;
  // where it is missing or refused, a scripted utterance plays so the flow can be seen end to end.
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!listening) return;
    let cancelled = false;
    let demoTimer: number | null = null;
    const runDemo = () => {
      if (cancelled || demoIdx.current >= DEMO_UTTERANCES.length) return;
      const line = DEMO_UTTERANCES[demoIdx.current];
      let i = 0;
      demoTimer = window.setInterval(() => {
        i += 1;
        setHeard(line.slice(0, i));
        if (i >= line.length) {
          window.clearInterval(demoTimer!);
          demoTimer = window.setTimeout(() => {
            if (cancelled) return;
            demoIdx.current += 1;
            setHeard("");
            p.onUtterance(line);
          }, 500);
        }
      }, 70);
    };
    let gotSpeech = false;
    const stopFn = p.speech.listen(
      (t, final) => {
        gotSpeech = true;
        setHeard(t);
        if (final && t.trim()) {
          setHeard("");
          p.onUtterance(t);
        }
      },
      () => {
        // Silence ended the session: listen again.
        if (!cancelled && !gotSpeech) setRound((r) => r + 1);
      },
      runDemo,
    );
    if (!stopFn) runDemo();
    return () => {
      cancelled = true;
      stopFn?.();
      if (demoTimer) {
        window.clearInterval(demoTimer);
        window.clearTimeout(demoTimer);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening, round]);

  const status = muted ? "마이크 꺼짐" : p.busy ? "생각하는 중" : speaking ? "말하는 중" : heard || "말씀하세요";

  return (
    <div className="composer-wrap">
      <div className={`voice-status${listening ? " is-listening" : ""}${speaking ? " is-speaking" : ""}`}>
        <span className="bars" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
        <span>{status}</span>
      </div>
      <div className="voice-controls">
        <button className="pill-btn" aria-label="카메라">
          <IconVideo />
        </button>
        <button
          className={`pill-btn${muted ? " is-alert" : ""}`}
          aria-label={muted ? "마이크 켜기" : "마이크 끄기"}
          aria-pressed={muted}
          onClick={() => setMuted((m) => !m)}
        >
          {muted ? <IconMicOff /> : <IconMic />}
        </button>
        <button
          className={`pill-btn${p.speech.speakerOn ? "" : " is-off"}`}
          aria-label={p.speech.speakerOn ? "스피커 끄기" : "스피커 켜기"}
          onClick={() => {
            if (p.speech.speakerOn) p.speech.stop();
            p.speech.setSpeakerOn(!p.speech.speakerOn);
          }}
        >
          <IconSpeaker />
        </button>
        <button className="pill-btn" aria-label="음성 설정">
          <IconGear />
        </button>
        <button className="mood-btn" aria-label="목소리 분위기">
          <IconSmile size={18} />
        </button>
      </div>
      <div className="composer composer-voice">
        <button className="icon-btn" aria-label="파일 첨부">
          <IconClip size={19} />
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && text.trim() && !e.nativeEvent.isComposing) {
              p.onSend(text);
              setText("");
            }
          }}
          placeholder="무엇이든 물어보세요"
          aria-label="메시지"
        />
        <button className="speak-btn" onClick={p.onExit}>
          <IconStop size={14} /> 종료
        </button>
      </div>
    </div>
  );
}
