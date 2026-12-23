import { useEffect, useRef, useState } from "react";
import {
  IconArrowUp,
  IconBack15,
  IconFwd15,
  IconInfo,
  IconPause,
  IconPlay,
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
  /** Left out where the screen already has a voice button. */
  onVoice?: () => void;
  /** Text put in the box for the user to read, edit and send themselves (`n` changes on every new draft). */
  draft?: { text: string; n: number };
  /** Opened on purpose: ready to type in. */
  focus?: boolean;
  /** Left again with nothing written. */
  onLeave?: () => void;
};

export function Composer(p: ComposerProps) {
  const [text, setText] = useState("");
  // A suggestion was put in the box: say so, since nothing is sent until the user sends it.
  const [hint, setHint] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (p.focus) ref.current?.focus(); }, []);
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
          <span>{t("고쳐서 보내세요.", "Edit, then send.")}</span>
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
          placeholder={t("메시지", "Message")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          onBlur={() => { if (!text.trim() && p.onLeave) window.setTimeout(p.onLeave, 160); }}
          aria-label={t("메시지", "Message")}
        />
        {p.busy ? (
            <button className="send-btn" aria-label={t("중지", "Stop")} onClick={p.onStop}>
              <IconStop size={16} />
            </button>
          ) : text.trim() ? (
            <button className="send-btn" aria-label={t("보내기", "Send")} onClick={submit}>
              <IconArrowUp size={18} />
            </button>
          ) : p.onVoice && (
            <button className="send-btn" aria-label={t("말하기", "Talk")} onClick={p.onVoice}>
              <IconWave size={19} />
            </button>
          )}
      </div>
    </div>
  );
}
