import { useEffect, useMemo, useRef, useState } from "react";
import {
  companions,
  replyFor,
  seedConversations,
  seedTasks,
  uid,
  type Conversation,
  type Msg,
  type Task,
} from "./data";
import { Sidebar } from "./Sidebar";
import { Thread } from "./Thread";
import { Composer, VoiceDock } from "./Composer";
import { Home, Proposals } from "./Home";
import { Briefing } from "./Briefing";
import { ConnectPage, seedVenues, type Venue } from "./Connect";
import { TasksPage, CompanionsPage, SettingsModal } from "./Pages";
import { CompanionView } from "./CompanionView";
import { IconCompose, IconGhost, IconMenu } from "./icons";
import { useSpeech } from "./speech";
import { Onboarding, type Profile } from "./Onboarding";

const KEY = "banns.profile.v1";
function loadProfile(): Profile | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Profile) : null;
  } catch {
    return null;
  }
}
function saveProfile(p: Profile | null) {
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: keep it in memory only */
  }
}

export type View = "chat" | "briefing" | "connect" | "tasks" | "companions" | "companion";

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(loadProfile);
  if (!profile)
    return (
      <Onboarding
        onDone={(p) => {
          saveProfile(p);
          setProfile(p);
        }}
      />
    );
  return (
    <Main
      profile={profile}
      onRestart={() => {
        saveProfile(null);
        setProfile(null);
      }}
    />
  );
}

function Main({ profile, onRestart }: { profile: Profile; onRestart: () => void }) {
  const [view, setView] = useState<View>("chat");
  const [conversations, setConversations] = useState<Conversation[]>(seedConversations);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [privateMsgs, setPrivateMsgs] = useState<Msg[] | null>(null);
  const [tasks, setTasks] = useState<Task[]>(seedTasks);
  const [venues, setVenues] = useState<Venue[]>(seedVenues);
  const [companionId, setCompanionId] = useState(companions[0].id);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [expert, setExpert] = useState(false);
  const [voice, setVoice] = useState(false);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const speech = useSpeech();

  const isPrivate = privateMsgs !== null;
  const active = conversations.find((c) => c.id === activeId) ?? null;
  const messages = isPrivate ? privateMsgs : active?.messages ?? [];

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const closeOnMobile = () => setSidebarOpen(false);

  function writeMessages(fn: (m: Msg[]) => Msg[], convId: string | null, priv: boolean) {
    if (priv) {
      setPrivateMsgs((m) => fn(m ?? []));
      return;
    }
    setConversations((list) => list.map((c) => (c.id === convId ? { ...c, messages: fn(c.messages) } : c)));
  }

  function stop() {
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
    setStreamingId(null);
  }

  function send(text: string, opts: { voice?: boolean } = {}) {
    const trimmed = text.trim();
    if (!trimmed || streamingId) return;
    stop();
    let convId = activeId;
    const priv = isPrivate;
    if (!priv && !convId) {
      convId = uid();
      const title = trimmed.length > 22 ? `${trimmed.slice(0, 22)}…` : trimmed;
      setConversations((list) => [{ id: convId!, title, when: "방금", voice: opts.voice, messages: [] }, ...list]);
      setActiveId(convId);
    }
    setView("chat");
    const reply = replyFor(trimmed, expert);
    const replyId = uid();
    const full = reply.text;
    writeMessages(
      (m) => [
        ...m,
        { id: uid(), role: "user", text: trimmed, voice: opts.voice },
        { ...reply, id: replyId, role: "assistant", text: "", approval: undefined, calendar: undefined },
      ],
      convId,
      priv,
    );
    setStreamingId(replyId);
    let i = 0;
    const startDelay = expert ? 700 : 250;
    window.setTimeout(() => {
      timer.current = window.setInterval(() => {
        i = Math.min(full.length, i + 3);
        const done = i >= full.length;
        writeMessages(
          (m) =>
            m.map((x) =>
              x.id === replyId
                ? { ...x, text: full.slice(0, i), ...(done ? { approval: reply.approval, calendar: reply.calendar } : {}) }
                : x,
            ),
          convId,
          priv,
        );
        if (done) {
          stop();
          if (opts.voice && speech.speakerOn) speech.say(replyId, full);
        }
      }, 18);
    }, startDelay);
  }

  function decide(msgId: string, status: "approved" | "objected") {
    const done = messages.find((x) => x.id === msgId)?.approval?.done;
    writeMessages(
      (m) => m.map((x) => (x.id === msgId && x.approval ? { ...x, approval: { ...x.approval, status } } : x)),
      activeId,
      isPrivate,
    );
    setToast(status === "approved" ? done ?? "승인했어요." : "취소했어요. 아무것도 실행되지 않았어요.");
  }

  function openConversation(id: string) {
    stop();
    speech.stop();
    setPrivateMsgs(null);
    setVoice(false);
    setConversations((list) =>
      list.map((c) => {
        if (c.id !== id || c.messages.length) return c;
        const r = replyFor(c.title, false);
        return { ...c, messages: [{ id: uid(), role: "user", text: c.title }, { ...r, id: uid(), role: "assistant" }] };
      }),
    );
    setActiveId(id);
    setView("chat");
    closeOnMobile();
  }

  function newChat() {
    stop();
    speech.stop();
    setPrivateMsgs(null);
    setActiveId(null);
    setVoice(false);
    setView("chat");
    closeOnMobile();
  }

  function togglePrivate() {
    stop();
    setActiveId(null);
    setPrivateMsgs((p) => (p === null ? [] : null));
  }

  function deleteConversation(id: string) {
    setConversations((list) => list.filter((c) => c.id !== id));
    if (activeId === id) setActiveId(null);
  }

  function togglePin(id: string) {
    setConversations((list) => list.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c)));
  }

  const companion = companions.find((c) => c.id === companionId)!;
  const empty = view === "chat" && messages.length === 0;

  const title = useMemo(() => {
    if (view === "tasks") return "예약 작업";
    if (view === "companions") return "컴패니언";
    return null;
  }, [view]);

  if (view === "companion") {
    return (
      <CompanionView
        companion={companion}
        onClose={() => setView("companions")}
        onSwitch={(id) => setCompanionId(id)}
        onSettings={() => setSettingsOpen(true)}
        settings={
          settingsOpen ? <SettingsModal profile={profile} onRestart={onRestart} onClose={() => setSettingsOpen(false)} /> : null
        }
      />
    );
  }

  return (
    <div className={`app${sidebarOpen ? " sidebar-open" : ""}${isPrivate ? " is-private" : ""}`}>
      <Sidebar
        name={profile.name}
        email={profile.email}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        conversations={conversations}
        activeId={isPrivate ? null : activeId}
        view={view}
        onOpen={openConversation}
        onNew={newChat}
        onTasks={() => {
          setView("tasks");
          closeOnMobile();
        }}
        onCompanions={() => {
          setView("companions");
          closeOnMobile();
        }}
        onSettings={() => {
          setSidebarOpen(false);
          setSettingsOpen(true);
        }}
        onDelete={deleteConversation}
        onPin={togglePin}
      />
      {sidebarOpen && <div className="scrim" onClick={() => setSidebarOpen(false)} />}

      <main className="main">
        <header className="topbar">
          <button className="round-btn" aria-label="메뉴" onClick={() => setSidebarOpen((o) => !o)}>
            <IconMenu />
          </button>
          {title ? (
            <div className="topbar-title">{title}</div>
          ) : (
            <nav className="seg" aria-label="모드">
              <button className={view === "chat" ? "on" : ""} onClick={() => setView("chat")}>
                질문
              </button>
              <button className={view === "briefing" ? "on" : ""} onClick={() => setView("briefing")}>
                브리핑
              </button>
              <button className={view === "connect" ? "on" : ""} onClick={() => setView("connect")}>
                연결
              </button>
            </nav>
          )}
          {empty || isPrivate ? (
            <button
              className={`round-btn${isPrivate ? " is-on" : ""}`}
              aria-label={isPrivate ? "비공개 채팅 끄기" : "비공개 채팅"}
              aria-pressed={isPrivate}
              onClick={togglePrivate}
              title="비공개 채팅"
            >
              <IconGhost />
            </button>
          ) : (
            <button className="round-btn" aria-label="새 대화" onClick={newChat}>
              <IconCompose />
            </button>
          )}
        </header>

        {view === "chat" && (
          <>
            <div className="scroll">
              {empty ? (
                <Home isPrivate={isPrivate} />
              ) : (
                <Thread
                  messages={messages}
                  streamingId={streamingId}
                  speakingId={speech.currentId}
                  onSpeak={(m) => speech.say(m.id, m.text)}
                  onCopy={(m) => {
                    navigator.clipboard?.writeText(m.text).catch(() => {});
                    setToast("복사했어요");
                  }}
                  onRetry={(m) => {
                    const idx = messages.findIndex((x) => x.id === m.id);
                    const prev = messages[idx - 1];
                    if (prev) send(prev.text);
                  }}
                  onDecide={decide}
                  onAsk={(q) => send(q)}
                  onFeedback={(good) => setToast(good ? "좋은 답변으로 표시했어요" : "알려주셔서 고마워요")}
                />
              )}
            </div>
            <div className="dock">
              {empty && !isPrivate && !voice && <Proposals onPick={(q) => send(q)} />}
              {voice ? (
                <VoiceDock
                  speech={speech}
                  busy={!!streamingId}
                  onUtterance={(t) => send(t, { voice: true })}
                  onExit={() => {
                    setVoice(false);
                    speech.stop();
                    stop();
                  }}
                  onSend={(t) => send(t, { voice: true })}
                />
              ) : (
                <Composer
                  dark={isPrivate}
                  expert={expert}
                  busy={!!streamingId}
                  speech={speech}
                  onToggleExpert={() => setExpert((e) => !e)}
                  onSend={(t) => send(t)}
                  onStop={stop}
                  onVoice={() => setVoice(true)}
                  onAttach={() => setToast("파일 첨부는 데모에서 막혀 있어요")}
                />
              )}
              <p className="fineprint">Banns는 돈이 움직이는 일은 항상 승인을 받고 실행해요.</p>
            </div>
          </>
        )}

        {view === "briefing" && (
          <div className="scroll">
            <Briefing onAsk={(q) => send(q)} />
          </div>
        )}

        {view === "connect" && (
          <div className="scroll">
            <ConnectPage venues={venues} onChange={setVenues} onToast={setToast} />
          </div>
        )}

        {view === "tasks" && (
          <div className="scroll">
            <TasksPage
              tasks={tasks}
              onToggle={(id) => setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, on: !t.on } : t)))}
              onAdd={(title) =>
                setTasks((ts) => [...ts, { id: uid(), title, schedule: "매일 오전 9:00", next: "내일 오전 9:00", on: true }])
              }
              onDelete={(id) => setTasks((ts) => ts.filter((t) => t.id !== id))}
            />
          </div>
        )}

        {view === "companions" && (
          <div className="scroll">
            <CompanionsPage
              onOpen={(id) => {
                setCompanionId(id);
                setView("companion");
              }}
            />
          </div>
        )}
      </main>

      {settingsOpen && <SettingsModal profile={profile} onRestart={onRestart} onClose={() => setSettingsOpen(false)} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
