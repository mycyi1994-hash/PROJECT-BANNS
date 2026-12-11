import { useEffect, useRef, useState } from "react";
import { Character } from "./Character";
import { locale, t, tx } from "./i18n";
import { companionLines, companions, uid, type Companion } from "./model";
import {
  IconArrowUp,
  IconCapture,
  IconChevron,
  IconGear,
  IconGrid,
  IconHanger,
  IconMic,
  IconMicOff,
  IconSpeaker,
  IconText,
  IconTrash,
  IconWave,
  IconX,
} from "./icons";

const OUTFITS = ["#f3ba2f", "#ffd66b", "#f8a01c", "#d5d8de", "#ffe9a8"];

type Line = { id: string; who: "me" | "ai"; text: string };

export function CompanionView({
  companion,
  onClose,
  onSwitch,
  onSettings,
}: {
  companion: Companion;
  onClose: () => void;
  onSwitch: (id: string) => void;
  onSettings: () => void;
}) {
  const [color, setColor] = useState(companion.color);
  const [menuOpen, setMenuOpen] = useState(false);
  const [textMode, setTextMode] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [talking, setTalking] = useState(false);
  const [caption, setCaption] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [flash, setFlash] = useState(false);
  const [turned, setTurned] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const idx = useRef(0);
  const timers = useRef<number[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  useEffect(() => {
    setColor(companion.color);
    setLines([]);
    say(tx(companion.greeting));
    return () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companion.id]);

  useEffect(() => {
    if (textMode) inputRef.current?.focus();
  }, [textMode]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 1800);
    return () => clearTimeout(id);
  }, [notice]);

  function say(text: string) {
    setLines((l) => [...l, { id: uid(), who: "ai", text }]);
    setCaption(text);
    setTalking(true);
    if (speaker && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = locale();
      window.speechSynthesis.speak(u);
    }
    const ms = Math.max(1200, text.length * 120);
    later(() => setTalking(false), ms);
    later(() => setCaption((c) => (c === text ? null : c)), ms + 1600);
  }

  function hear(text: string) {
    if (!text.trim()) return;
    setLines((l) => [...l, { id: uid(), who: "me", text }]);
    setCaption(text);
    later(() => {
      const reply = companionLines[idx.current % companionLines.length];
      idx.current += 1;
      say(tx(reply));
    }, 700);
  }

  const menu = [
    {
      key: "capture",
      label: t("캡처", "Capture"),
      icon: <IconCapture size={18} />,
      run: () => {
        setFlash(true);
        later(() => setFlash(false), 250);
        setNotice(t("사진을 저장했어요", "Photo saved"));
      },
    },
    {
      key: "outfit",
      label: t("옷 바꾸기", "Change outfit"),
      icon: <IconHanger size={18} />,
      run: () => setColor((c) => OUTFITS[(OUTFITS.indexOf(c) + 1) % OUTFITS.length]),
    },
    {
      key: "erase",
      label: t("대화 지우기", "Clear chat"),
      icon: <IconTrash size={18} />,
      run: () => {
        setLines([]);
        setCaption(null);
        setNotice(t("대화를 지웠어요", "Chat cleared"));
      },
    },
    {
      key: "speaker",
      label: speaker ? t("스피커 끄기", "Speaker off") : t("스피커 켜기", "Speaker on"),
      icon: <IconSpeaker size={18} />,
      run: () => {
        if (speaker && "speechSynthesis" in window) window.speechSynthesis.cancel();
        setSpeaker((s) => !s);
      },
    },
    { key: "settings", label: t("설정", "Settings"), icon: <IconGear size={18} />, run: onSettings },
  ];

  return (
    <div className="companion" style={{ background: `linear-gradient(180deg, ${companion.bg[0]} 0%, ${companion.bg[1]} 70%)` }}>
      {flash && <div className="flash" />}
      <div className="comp-top">
        <button className="glass-btn" aria-label={t("닫기", "Close")} onClick={onClose}>
          <IconX />
        </button>
        <button className="comp-name" onClick={() => setPicker((p) => !p)} aria-expanded={picker}>
          {tx(companion.name)} <IconChevron size={16} />
        </button>
        <button className="glass-btn" aria-label={t("메뉴", "Menu")} aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
          <IconGrid />
        </button>
      </div>

      {picker && (
        <div className="comp-picker">
          {companions.map((c) => (
            <button
              key={c.id}
              className={c.id === companion.id ? "on" : ""}
              onClick={() => {
                onSwitch(c.id);
                setPicker(false);
              }}
            >
              <b>{tx(c.name)}</b>
              <span>{tx(c.role)}</span>
            </button>
          ))}
        </div>
      )}

      <div className={`comp-menu${menuOpen ? " is-open" : ""}`}>
        {menu.map((m) => (
          <button key={m.key} onClick={m.run} aria-label={m.label}>
            <span className="comp-menu-label">{m.label}</span>
            <span className="glass-btn small">{m.icon}</span>
          </button>
        ))}
        <button onClick={() => setMenuOpen((o) => !o)} aria-label={menuOpen ? t("접기", "Collapse") : t("펼치기", "Expand")}>
          <span className="comp-menu-label">{t("접기", "Collapse")}</span>
          <span className="glass-btn small">
            <IconChevron size={18} className={menuOpen ? "flip" : ""} />
          </span>
        </button>
      </div>

      <div className="comp-stage-full" onClick={() => setTurned((x) => !x)}>
        <Character color={color} talking={talking} listening={!talking && !muted} size={300} turned={turned} />
        <div className={`caption${caption ? " is-on" : ""}`}>
          {!caption && !muted && (
            <>
              <IconWave size={14} /> {t("말해 보세요", "Say something")}
            </>
          )}
          {caption}
        </div>
      </div>

      <aside className="transcript" aria-label={t("대화 기록", "Transcript")}>
        <div className="transcript-head">{t("대화", "Chat")}</div>
        <ul>
          {lines.map((l) => (
            <li key={l.id} className={l.who}>
              {l.text}
            </li>
          ))}
        </ul>
      </aside>

      {notice && <div className="toast">{notice}</div>}

      <div className="comp-bottom">
        {textMode ? (
          <form
            className="glass-input"
            onSubmit={(e) => {
              e.preventDefault();
              hear(draft);
              setDraft("");
            }}
          >
                        <input ref={inputRef} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t("무엇이든 물어보세요", "Ask anything")} aria-label={t("메시지", "Message")} />
            <button type="submit" className="send-btn light" aria-label={t("보내기", "Send")} disabled={!draft.trim()}>
              <IconArrowUp size={18} />
            </button>
            <button type="button" className="icon-btn" aria-label={t("음성으로", "Use voice")} onClick={() => setTextMode(false)}>
              <IconMic size={19} />
            </button>
          </form>
        ) : (
          <>
            <button
              className={`glass-btn${muted ? " is-alert" : ""}`}
              aria-label={muted ? t("마이크 켜기", "Unmute") : t("마이크 끄기", "Mute")}
              onClick={() => setMuted((m) => !m)}
            >
              {muted ? <IconMicOff /> : <IconMic />}
            </button>
            <button className="glass-pill" onClick={() => hear(t("오늘 밤에 뭐 중요한 거 있어?", "Anything important tonight?"))}>
              <IconWave size={18} />
              <span>{t("눌러서 말하기", "Tap to talk")}</span>
            </button>
            <button className="text-btn" onClick={() => setTextMode(true)}>
              <IconText size={17} /> {t("텍스트", "Text")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
