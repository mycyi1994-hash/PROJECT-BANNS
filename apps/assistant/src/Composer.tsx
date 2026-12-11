import { useEffect, useRef, useState } from "react";
import {
  IconArrowUp,
  IconBack15,
  IconBulb,
  IconClip,
  IconFwd15,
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
  expert: boolean;
  busy: boolean;
  speech: Speech;
  onToggleExpert: () => void;
  onSend: (text: string) => void;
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
      (heard) => setText(heard),
      () => setDictating(false),
    );
    if (stopFn) {
      stopDictation.current = stopFn;
      setDictating(true);
    } else {
      setText(t("오늘 밤 중요한 경제 일정 알려줘", "What matters on the calendar tonight?"));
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
          placeholder={dictating ? t("듣고 있어요…", "Listening…") : t("물어보거나, 시키거나, 규칙을 말해 보세요", "Ask, tell me what to do, or set a rule")}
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
          <button className="icon-btn" aria-label={t("파일 첨부", "Attach a file")} onClick={p.onAttach}>
            <IconClip size={19} />
          </button>
          <button className={`chip${p.expert ? " is-on" : ""}`} onClick={p.onToggleExpert} aria-pressed={p.expert}>
            <IconBulb size={17} /> {t("전문가", "Expert")}
          </button>
          <span className="grow" />
          <button
            className={`icon-btn${dictating ? " is-rec" : ""}`}
            aria-label={dictating ? t("받아쓰기 중지", "Stop dictation") : t("받아쓰기", "Dictate")}
            onClick={dictate}
          >
            <IconMic size={19} />
          </button>
          {p.busy ? (
            <button className="send-btn" aria-label={t("중지", "Stop")} onClick={p.onStop}>
              <IconStop size={16} />
            </button>
          ) : text.trim() ? (
            <button className="send-btn" aria-label={t("보내기", "Send")} onClick={submit}>
              <IconArrowUp size={18} />
            </button>
          ) : (
            <button className="speak-btn" onClick={p.onVoice}>
              <IconWave size={17} /> {t("말하기", "Talk")}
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

const utterances = () => [
  t("오늘 밤 중요한 일정 있어?", "Anything important tonight?"),
  t("ETH 롱 청산 위험 알려줘", "How close is my ETH long to liquidation?"),
  t("손절하면 1시간 동안 새 주문 막아줘", "Block new orders for 1 hour after a stop-loss"),
];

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
      const all = utterances();
      if (cancelled || demoIdx.current >= all.length) return;
      const line = all[demoIdx.current];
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
      (said, final) => {
        gotSpeech = true;
        setHeard(said);
        if (final && said.trim()) {
          setHeard("");
          p.onUtterance(said);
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

  const status = muted ? t("마이크 꺼짐", "Mic off") : p.busy ? t("생각하는 중", "Thinking") : speaking ? t("말하는 중", "Speaking") : heard || t("말씀하세요", "Go ahead");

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
                <button
          className={`pill-btn${muted ? " is-alert" : ""}`}
          aria-label={muted ? t("마이크 켜기", "Unmute") : t("마이크 끄기", "Mute")}
          aria-pressed={muted}
          onClick={() => setMuted((m) => !m)}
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
      <div className="composer composer-voice">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && text.trim() && !e.nativeEvent.isComposing) {
              p.onSend(text);
              setText("");
            }
          }}
          placeholder={t("글로 써도 돼요", "Or type it")}
          aria-label={t("메시지", "Message")}
        />
        <button className="speak-btn" onClick={p.onExit}>
          <IconStop size={14} /> {t("종료", "End")}
        </button>
      </div>
    </div>
  );
}
