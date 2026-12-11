import { useEffect, useRef, useState, type ReactNode } from "react";
import { Character } from "./Character";
import { companionLines, companions, uid, type Companion } from "./data";
import {
  IconArrowUp,
  IconCapture,
  IconChevron,
  IconClip,
  IconGear,
  IconGrid,
  IconHanger,
  IconMic,
  IconMicOff,
  IconSpeaker,
  IconText,
  IconTrash,
  IconVideo,
  IconWave,
  IconX,
} from "./icons";

const OUTFITS = ["#ffffff", "#ffd9b8", "#d8dcff", "#c9f0d9", "#ffe3ef"];

type Line = { id: string; who: "me" | "ai"; text: string };

export function CompanionView({
  companion,
  onClose,
  onSwitch,
  onSettings,
  settings,
}: {
  companion: Companion;
  onClose: () => void;
  onSwitch: (id: string) => void;
  onSettings: () => void;
  settings: ReactNode;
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
    say(companion.greeting);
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
    const t = window.setTimeout(() => setNotice(null), 1800);
    return () => clearTimeout(t);
  }, [notice]);

  function say(text: string) {
    setLines((l) => [...l, { id: uid(), who: "ai", text }]);
    setCaption(text);
    setTalking(true);
    if (speaker && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "ko-KR";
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
      say(reply);
    }, 700);
  }

  const menu = [
    {
      key: "capture",
      label: "캡처",
      icon: <IconCapture size={18} />,
      run: () => {
        setFlash(true);
        later(() => setFlash(false), 250);
        setNotice("사진을 저장했어요");
      },
    },
    {
      key: "outfit",
      label: "옷 바꾸기",
      icon: <IconHanger size={18} />,
      run: () => setColor((c) => OUTFITS[(OUTFITS.indexOf(c) + 1) % OUTFITS.length]),
    },
    {
      key: "erase",
      label: "대화 지우기",
      icon: <IconTrash size={18} />,
      run: () => {
        setLines([]);
        setCaption(null);
        setNotice("대화를 지웠어요");
      },
    },
    {
      key: "speaker",
      label: speaker ? "스피커 끄기" : "스피커 켜기",
      icon: <IconSpeaker size={18} />,
      run: () => {
        if (speaker && "speechSynthesis" in window) window.speechSynthesis.cancel();
        setSpeaker((s) => !s);
      },
    },
    { key: "settings", label: "설정", icon: <IconGear size={18} />, run: onSettings },
  ];

  return (
    <div className="companion" style={{ background: `linear-gradient(180deg, ${companion.bg[0]} 0%, ${companion.bg[1]} 70%)` }}>
      {flash && <div className="flash" />}
      <div className="comp-top">
        <button className="glass-btn" aria-label="닫기" onClick={onClose}>
          <IconX />
        </button>
        <button className="comp-name" onClick={() => setPicker((p) => !p)} aria-expanded={picker}>
          {companion.name} <IconChevron size={16} />
        </button>
        <button className="glass-btn" aria-label="메뉴" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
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
              <b>{c.name}</b>
              <span>{c.role}</span>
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
        <button onClick={() => setMenuOpen((o) => !o)} aria-label={menuOpen ? "접기" : "펼치기"}>
          <span className="comp-menu-label">접기</span>
          <span className="glass-btn small">
            <IconChevron size={18} className={menuOpen ? "flip" : ""} />
          </span>
        </button>
      </div>

      <div className="comp-stage-full" onClick={() => setTurned((t) => !t)}>
        <Character color={color} talking={talking} listening={!talking && !muted} size={340} turned={turned} />
        <div className={`caption${caption ? " is-on" : ""}`}>
          {!caption && !muted && (
            <>
              <IconWave size={14} /> 말해 보세요
            </>
          )}
          {caption}
        </div>
      </div>

      <aside className="transcript" aria-label="대화 기록">
        <div className="transcript-head">대화</div>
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
            <button type="button" className="icon-btn" aria-label="파일 첨부">
              <IconClip size={19} />
            </button>
            <input ref={inputRef} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="무엇이든 물어보세요" aria-label="메시지" />
            <button type="submit" className="send-btn light" aria-label="보내기" disabled={!draft.trim()}>
              <IconArrowUp size={18} />
            </button>
            <button type="button" className="icon-btn" aria-label="음성으로" onClick={() => setTextMode(false)}>
              <IconMic size={19} />
            </button>
          </form>
        ) : (
          <>
            <button
              className={`glass-btn${muted ? " is-alert" : ""}`}
              aria-label={muted ? "마이크 켜기" : "마이크 끄기"}
              onClick={() => setMuted((m) => !m)}
            >
              {muted ? <IconMicOff /> : <IconMic />}
            </button>
            <button className="glass-btn" aria-label="카메라" onClick={() => setNotice("카메라는 데모에서 꺼져 있어요")}>
              <IconVideo />
            </button>
            <button className="glass-pill" onClick={() => hear("오늘 밤에 뭐 중요한 거 있어?")}>
              <IconClip size={18} />
              <span>무엇이든 물어보세요</span>
            </button>
            <button className="text-btn" onClick={() => setTextMode(true)}>
              <IconText size={17} /> 텍스트
            </button>
          </>
        )}
      </div>
      {settings}
    </div>
  );
}
