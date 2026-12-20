import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Boundary } from "./Boundary";
import { copyAnd } from "./clipboard";
import { flushSync } from "react-dom";
import { ask, describeEffect } from "./api";
import { call, sessionToken, useSession } from "./server";
import { DataSource } from "./source";
import { AppCtx, type AppApi, type Page, type Tab, type View } from "./app-context";
import { useBack, useBackDepth } from "./back";
import { Activity } from "./Activity";
import { CompanionView } from "./CompanionView";
import { CompanionsPage } from "./Companions";
import { Composer, VoiceDock } from "./Composer";
import { ConnectPage } from "./Connect";
import { Home, Proposals } from "./Home";
import { BellButton, Inbox } from "./Inbox";
import { resetInbox } from "./inbox";
import { Journal } from "./Journal";
import { resetJournal } from "./journal";
import { Checkup } from "./Checkup";
import { Tour, markTourSeen, resetTour } from "./Tour";
import { Report } from "./Report";
import { IconChevronLeft, IconCompose, IconGhost, IconMenu } from "./icons";
import { getLang, t, tx, useLang } from "./i18n";
import { Lab } from "./Lab";
import { APPROVAL_WINDOW, companions, seedPrompts, uid, type Conversation, type Msg } from "./model";
import { NightLink } from "./NightLink";
import { WatchProvider, useWatch } from "./night/WatchContext";
import { multiUser, remote, standalone } from "./night/client";
import { NightWatch, WatchTools } from "./night/NightWatch";
import { DEFAULT, Onboarding, type Profile } from "./Onboarding";
import { ServerHome } from "./Account";
import { myVault } from "./wallet";
import { DesktopRail } from "./DesktopRail";
import { Overview } from "./Overview";
import { Portfolio } from "./Portfolio";
import { Rules } from "./Rules";
import { Settings } from "./Settings";
import { Sidebar } from "./Sidebar";
import { useSpeech } from "./speech";
import { StoreProvider, useStore } from "./store";
import { TasksPage } from "./Tasks";
import { Thread } from "./Thread";
import { Today } from "./Today";
import { Scrim, Toast } from "./ui";

const PROFILE_KEY = "banns.profile.v2";
const CHATS_KEY = "banns.chats.v3";

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: keep it in memory only */
  }
}

const watchEntry = new URLSearchParams(location.search).get("view") === "watch";
const guest = (): Profile => ({ ...DEFAULT, name: t("게스트", "Guest") });

export default function App() {
  useLang();
  const session = useSession();
  useEffect(() => { if (remote) write(CHATS_KEY, null); }, []);
  // Direct and embedded demos open the same phone as the rest of the app.
  // A guest profile only skips the product tour. The watch server has its own lock, and on an
  // assistant server sign-up is the invite and the vault owner's signature, not the demo log-in.
  const [entry, setEntry] = useState<"call" | "chat" | "watch" | undefined>(watchEntry ? "watch" : undefined);
  const [profile, setProfile] = useState<Profile | null>(() => remote ? guest() : read<Profile>(PROFILE_KEY) ?? (watchEntry || standalone || new URLSearchParams(location.search).has("view") ? guest() : null));
  function enter(next: "call" | "chat") {
    setEntry(next);
    write(PROFILE_KEY, guest());
    setProfile(guest());
  }
  if (!profile) return <Onboarding onWatch={() => enter("call")} onTalk={() => enter("chat")} />;
  return (
    <StoreProvider key={remote ? session ?? "guest" : "demo"} dailyLimit={profile.dailyLimit}>
      <WatchProvider>
        <Main
          entry={entry}
          profile={profile}
          onProfile={(p) => {
            if (!remote) write(PROFILE_KEY, p);
            setProfile(p);
          }}
          onRestart={() => {
            write(PROFILE_KEY, null);
            write(CHATS_KEY, null);
            setEntry(undefined);
            setProfile(null);
          }}
        />
      </WatchProvider>
    </StoreProvider>
  );
}

const TABS: Tab[] = ["overview", "chat", "watch"];
const isTab = (v: View): v is Tab => (TABS as View[]).includes(v);
const VIEWS: View[] = ["watch", "watchHistory", "watchInsights", "overview", "chat", "today", "connect", "portfolio", "rules", "lab", "activity", "tasks", "companions", "settings", "inbox", "journal", "report", "checkup"];
const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

type Nav = "fwd" | "back";
type Transition = { finished: Promise<unknown> };
/** Changes the screen with the old one fading out toward where it came from. Falls back to a plain change. */
function withTransition(dir: Nav, change: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => Transition };
  const root = document.documentElement;
  if (!doc.startViewTransition || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || root.dataset.nav) return change();
  root.dataset.nav = dir;
  // Kept after the transition: the pages' own enter animation must not replay once the screen is already in.
  root.dataset.vt = "1";
  const done = () => delete root.dataset.nav;
  try {
    doc.startViewTransition(() => flushSync(change)).finished.then(done, done);
  } catch {
    done();
    change();
  }
}

function Main({ profile, onProfile, onRestart, entry }: { entry?: "call" | "chat" | "watch"; profile: Profile; onProfile: (p: Profile) => void; onRestart: () => void }) {
  const store = useStore();
  const storeRef = useRef(store);
  storeRef.current = store;

  // Home-screen shortcuts open a screen directly (?view=today).
  const [stack, setStack] = useState<View[]>(() => {
    if (entry) return [entry === "chat" ? "chat" : "watch"];
    const v = new URLSearchParams(window.location.search).get("view") as View | null;
    return v && v !== "companion" && VIEWS.includes(v) ? (isTab(v) ? [v] : ["overview", v]) : ["overview"];
  });
  const [tour, setTour] = useState<number | null>(null);
  const [draft, setDraft] = useState<{ text: string; n: number }>();
  const view = stack[stack.length - 1];
  const [conversations, setConversations] = useState<Conversation[]>(() => remote ? [] : read<Conversation[]>(CHATS_KEY) ?? []);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [privateMsgs, setPrivateMsgs] = useState<Msg[] | null>(null);
  const [companionId, setCompanionId] = useState(companions[0].id);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [expert, setExpert] = useState(false);
  const [voice, setVoice] = useState(false);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const run = useRef(0);
  const speech = useSpeech();
  const watch = useWatch();
  const walkthrough = useRef(false);
  useEffect(() => {
    if (entry === "call" && !walkthrough.current && watch.view && !watch.view.state.active) {
      walkthrough.current = true;
      void watch.act({ type: "walkthrough", lang: getLang(), origin: "direct" });
    }
  }, [entry, watch.view]);
  useEffect(() => {
    if (!watch.showScreen) return;
    setSidebarOpen(false);
    setTour(null);
    setStack(["watch"]);
    watch.setShowScreen(false);
  }, [watch.showScreen, watch.setShowScreen]);
  const callId = watch.view?.call?.id;
  const inCall = useRef(false);
  inCall.current = callId !== undefined;
  useEffect(() => {
    if (callId !== undefined) {
      setVoice(false);
      speech.stop();
    }
  }, [callId]);
  useEffect(() => {
    const onPush = (e: MessageEvent) => {
      if (e.data?.type !== "banns-open-watch") return;
      setSidebarOpen(false);
      setTour(null);
      setStack(["watch"]);
    };
    navigator.serviceWorker?.addEventListener("message", onPush);
    return () => navigator.serviceWorker?.removeEventListener("message", onPush);
  }, []);

  const isPrivate = privateMsgs !== null;
  const active = conversations.find((c) => c.id === activeId) ?? null;
  const messages = isPrivate ? privateMsgs : active?.messages ?? [];

  useEffect(() => { if (!remote) write(CHATS_KEY, conversations); }, [conversations]);
  useEffect(() => () => { run.current++; }, []);

  useEffect(() => {
    const off = () => setToast(t("오프라인이에요", "You are offline"));
    const on = () => setToast(t("다시 연결됐어요", "Back online"));
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => {
      window.removeEventListener("offline", off);
      window.removeEventListener("online", on);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Where each screen was scrolled to, so a tab or the page behind comes back where it was left.
  const scrollAt = useRef<Partial<Record<View, number>>>({});
  const scroller = useRef<HTMLDivElement>(null);

  const go = (v: View) => {
    if (v === view) return setSidebarOpen(false);
    if (voice && v !== "chat") {
      setVoice(false);
      speech.stop();
    }
    if (!isTab(v)) delete scrollAt.current[v];
    const dir: Nav = isTab(v) && isTab(view) && TABS.indexOf(v) < TABS.indexOf(view) ? "back" : "fwd";
    withTransition(dir, () => {
      setSidebarOpen(false);
      setStack((s) => (isTab(v) ? [v] : s[s.length - 1] === v ? s : [...s, v]));
    });
  };
  const back = () => withTransition("back", () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : ["overview"])));

  // The phone's back button: pages first, then a tab returns to the first one, then it leaves the app.
  useBackDepth(stack.length - 1 + (stack[0] === "overview" ? 0 : 1), back);
  useBack(sidebarOpen, () => setSidebarOpen(false));
  useBack(voice, () => {
    setVoice(false);
    speech.stop();
    stop();
  });

  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scrollAt.current[view] ?? 0;
  }, [view]);

  function writeMessages(fn: (m: Msg[]) => Msg[], convId: string | null, priv: boolean) {
    if (priv) {
      setPrivateMsgs((m) => fn(m ?? []));
      return;
    }
    setConversations((list) => list.map((c) => (c.id === convId ? { ...c, messages: fn(c.messages) } : c)));
  }

  function stop() {
    run.current += 1;
    setStreamingId(null);
  }

  async function send(text: string, opts: { voice?: boolean; into?: string; fresh?: boolean } = {}) {
    const trimmed = text.trim();
    if (!trimmed || streamingId) return;
    if (remote && !sessionToken() && (multiUser || watch.view?.state.mode !== "demo")) {
      go(multiUser ? "connect" : "watch");
      return;
    }
    const mine = ++run.current;
    // "fresh" starts a new conversation no matter which one was open when the caller was created.
    let convId = opts.fresh ? null : (opts.into ?? activeId);
    const priv = isPrivate && !opts.into && !opts.fresh;
    if (!priv && !convId) {
      convId = remote ? crypto.randomUUID() : uid();
      const title = trimmed.length > 24 ? `${trimmed.slice(0, 24)}…` : trimmed;
      setConversations((list) => [{ id: convId!, title, at: Date.now(), voice: opts.voice, messages: [] }, ...list]);
      setActiveId(convId);
    }
    setStack(["chat"]);
    setSidebarOpen(false);
    const replyId = uid();
    const mode = expert ? "expert" : "fast";
    writeMessages(
      (m) => [...m, { id: uid(), role: "user", text: trimmed, voice: opts.voice }, { id: replyId, role: "assistant", text: "", mode }],
      convId,
      priv,
    );
    setStreamingId(replyId);
    let reply: Awaited<ReturnType<typeof ask>>;
    try {
      [reply] = await Promise.all([ask(trimmed, { store: storeRef.current, expert, name: profile.name, thread: convId ?? undefined, private: priv }), sleep(expert ? 1100 : 450)]);
    } catch (e) {
      console.error(e);
      if (run.current !== mine) return;
      writeMessages((m) => m.map((x) => (x.id === replyId ? { ...x, failed: true } : x)), convId, priv);
      setStreamingId(null);
      return;
    }
    if (run.current !== mine) return;
    const full = reply.text;
    for (let i = 0; i < full.length; ) {
      i = Math.min(full.length, i + 4);
      const part = full.slice(0, i);
      writeMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: part, seconds: reply.seconds } : x)), convId, priv);
      await sleep(16);
      if (run.current !== mine) return;
    }
    const expiresAt = Date.now() + APPROVAL_WINDOW;
    const cards = reply.cards?.map((c) => (c.type === "approval" ? { ...c, approval: { ...c.approval, expiresAt } } : c));
    writeMessages((m) => m.map((x) => (x.id === replyId ? { ...x, ...reply, cards, id: replyId, role: "assistant" } : x)), convId, priv);
    setStreamingId(null);
    if (opts.voice && speech.speakerOn && !inCall.current) speech.say(replyId, full);
  }

  function setCard(msgId: string, index: number, fn: (a: Extract<NonNullable<Msg["cards"]>[number], { type: "approval" }>["approval"]) => typeof a) {
    writeMessages(
      (m) =>
        m.map((x) =>
          x.id === msgId && x.cards
            ? { ...x, cards: x.cards.map((c, i) => (i === index && c.type === "approval" ? { ...c, approval: fn(c.approval) } : c)) }
            : x,
        ),
      activeId,
      isPrivate,
    );
  }

  function approve(msgId: string, index: number) {
    const card = messages.find((x) => x.id === msgId)?.cards?.[index];
    if (!card || card.type !== "approval" || card.approval.status !== "pending") return;
    const a = card.approval;
    if (a.expiresAt && Date.now() > a.expiresAt) return;
    if (a.effect.kind === "freeze" && myVault()) {
      go("rules");
      setToast(t("금고에서 직접 정지 상태를 변경해 주세요.", "Change the pause switch in your vault."));
      return;
    }
    const d = describeEffect(a);
    const receipt = store.execute(a.effect, d.title, d.amount);
    setCard(msgId, index, (x) => ({ ...x, status: "approved", receipt }));
    setToast(tx(a.done));
  }

  function object(msgId: string, index: number) {
    setCard(msgId, index, (x) => ({ ...x, status: "objected" }));
    setToast(t("취소했어요", "Cancelled"));
  }

  function openConversation(id: string) {
    stop();
    speech.stop();
    setPrivateMsgs(null);
    setVoice(false);
    setActiveId(id);
    setStack(["chat"]);
    setSidebarOpen(false);
    const c = conversations.find((x) => x.id === id);
    const prompt = seedPrompts[id];
    if (c && !c.messages.length && prompt) window.setTimeout(() => void send(tx(prompt), { into: id }), 0);
  }

  function newChat() {
    stop();
    speech.stop();
    setPrivateMsgs(null);
    setActiveId(null);
    setVoice(false);
    setStack(["chat"]);
    setSidebarOpen(false);
  }

  function togglePrivate() {
    stop();
    setActiveId(null);
    setPrivateMsgs((p) => (p === null ? [] : null));
  }

  const app: AppApi = useMemo(
    () => ({
      view,
      go,
      back,
      toast: setToast,
      ask: (text: string) => {
        setPrivateMsgs(null);
        setActiveId(null);
        window.setTimeout(() => void send(text, { fresh: true }), 0);
      },
      name: profile.name,
      explain: profile.experience !== "pro",
      startTour: () => setTour(0),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, profile.name, profile.experience, streamingId, activeId, isPrivate, expert, voice],
  );

  const companion = companions.find((c) => c.id === companionId)!;
  const empty = view === "chat" && messages.length === 0;

  const pageTitle: Record<Page, string> = {
    today: remote ? t("브리핑", "Briefing") : t("오늘 일정", "Today"),
    connect: remote ? t("계정 및 연결", "Account") : t("거래소 연결", "Exchange"),
    watchHistory: t("감시 기록", "Watch history"),
    watchInsights: t("개인화", "Insights"),
    portfolio: t("자산", "Assets"),
    rules: t("내 규칙", "My rules"),
    lab: t("방어 테스트", "Attack lab"),
    activity: t("활동 기록", "Activity"),
    tasks: t("예약 작업", "Scheduled"),
    companions: t("컴패니언", "Companions"),
    settings: t("설정", "Settings"),
    inbox: t("알림", "Notifications"),
    journal: t("매매 일지", "Trade journal"),
    report: t("주간 리포트", "Weekly report"),
    checkup: t("보안 점검", "Security checkup"),
  };

  if (view === "companion") {
    return (
      <AppCtx.Provider value={app}>
        <CompanionView companion={companion} onClose={back} onSwitch={(id) => setCompanionId(id)} onSettings={() => go("settings")} />
      </AppCtx.Provider>
    );
  }

  const tab = isTab(view);

  return (
    <AppCtx.Provider value={app}>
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
          onGo={go}
          onDelete={async (id) => {
            if (multiUser) {
              try { await call("me/chats/clear", { thread: id }); }
              catch { setToast(t("대화를 지우지 못했어요", "Could not delete chat")); return; }
            }
            if (activeId === id) stop();
            setConversations((list) => list.filter((c) => c.id !== id));
            if (activeId === id) setActiveId(null);
          }}
          onPin={(id) => setConversations((list) => list.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c)))}
        />
        {sidebarOpen && <Scrim onClick={() => setSidebarOpen(false)} />}

        <DesktopRail menu={() => setSidebarOpen(true)} />
        <main className="main">
          <header className="topbar">
            {tab ? (
              <button className="round-btn" aria-label={t("메뉴", "Menu")} onClick={() => setSidebarOpen((o) => !o)}>
                <IconMenu />
              </button>
            ) : (
              <button className="round-btn" aria-label={t("뒤로", "Back")} onClick={back}>
                <IconChevronLeft />
              </button>
            )}
            {tab ? (
              <>
              <h1 className="desk-title">{view === "watch" ? t("야간 감시", "Night watch") : view === "chat" ? t("대화", "Talk") : t("홈", "Home")}</h1>
              <nav className="seg" aria-label={t("화면", "Screens")}>
                {(
                  [
                    ["overview", t("홈", "Home")],
                    ["chat", t("대화", "Talk")],
                    ["watch", t("감시", "Watch")],
                  ] as [Tab, string][]
                ).map(([v, label]) => (
                  <button key={v} className={view === v ? "on" : ""} aria-current={view === v ? "page" : undefined} onClick={() => go(v)}>
                    {label}
                  </button>
                ))}
              </nav>
              </>
            ) : (
              <div className="topbar-title">{pageTitle[view as Page]}</div>
            )}
            {view.startsWith("watch") ? (
              <WatchTools />
            ) : !remote && view === "chat" && (empty || isPrivate) ? (
              <button
                className={`round-btn${isPrivate ? " is-on" : ""}`}
                aria-label={isPrivate ? t("비공개 채팅 끄기", "Leave private chat") : t("비공개 채팅", "Private chat")}
                aria-pressed={isPrivate}
                onClick={togglePrivate}
              >
                <IconGhost />
              </button>
            ) : view === "today" || view === "overview" ? (
              multiUser ? <button className="round-btn" aria-label={t("연결", "Account")} onClick={() => go("connect")}><IconMenu /></button> : <BellButton />
            ) : tab ? (
              <button className="round-btn" aria-label={t("새 대화", "New chat")} onClick={newChat}>
                <IconCompose />
              </button>
            ) : (
              <span className="round-spacer" />
            )}
          </header>
          <DataSource />
          {!view.startsWith("watch") && view !== "overview" && view !== "connect" && view !== "rules" && (
            <NightLink alertOnly />
          )}
          {tour !== null && (
            <Tour
              step={tour}
              onStep={setTour}
              onEnd={() => {
                markTourSeen();
                setTour(null);
              }}
            />
          )}

          <Boundary key={view}>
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
                      copyAnd(m.text, setToast);
                    }}
                    onRetry={(m) => {
                      const idx = messages.findIndex((x) => x.id === m.id);
                      const prev = messages[idx - 1];
                      if (!prev) return;
                      // An answer that never came is replaced, not stacked under a second copy of the question.
                      if (!m.text && !m.cards?.length) writeMessages((list) => list.filter((x) => x.id !== m.id && x.id !== prev.id), activeId, isPrivate);
                      void send(prev.text);
                    }}
                    onApprove={approve}
                    onObject={object}
                    // With a real model, a suggested next step is model output: it goes into the box for the
                    // user to send as their own words, never straight to the assistant as if they had said it.
                    onAsk={(q) => (sessionToken() ? setDraft((d) => ({ text: q, n: (d?.n ?? 0) + 1 })) : void send(q))}
                  />
                )}
              </div>
              <div className="dock">
                {empty && !isPrivate && !voice && <Proposals onPick={(q) => void send(q)} />}
                {voice ? (
                  <VoiceDock
                    speech={speech}
                    busy={!!streamingId}
                    onUtterance={(x) => void send(x, { voice: true })}
                    onExit={() => {
                      setVoice(false);
                      speech.stop();
                      stop();
                    }}
                    onSend={(x) => void send(x, { voice: true })}
                  />
                ) : (
                  <Composer
                    dark={isPrivate}
                    expert={expert}
                    busy={!!streamingId}
                    speech={speech}
                    onToggleExpert={() => setExpert((e) => !e)}
                    onSend={(x) => void send(x)}
                    onStop={stop}
                    onVoice={() => setVoice(true)}
                    draft={draft}
                  />
                )}
              </div>
            </>
          )}

          {view !== "chat" && (
            <div className="scroll" key={view} ref={scroller} onScroll={(e) => (scrollAt.current[view] = e.currentTarget.scrollTop)}>
              {view.startsWith("watch") && <NightWatch />}
              {view === "overview" && <Overview />}
              {view === "today" && <Today />}
              {view === "connect" && (multiUser ? <div className="page"><ServerHome connection /></div> : <ConnectPage />)}
              {view === "portfolio" && <Portfolio />}
              {view === "rules" && <Rules />}
              {view === "lab" && <Lab />}
              {view === "activity" && <Activity />}
              {view === "tasks" && <TasksPage />}
              {view === "inbox" && <Inbox />}
              {view === "journal" && <Journal />}
              {view === "report" && <Report />}
              {view === "checkup" && <Checkup />}
              {view === "companions" && (
                <CompanionsPage
                  onOpen={(id) => {
                    setCompanionId(id);
                    go("companion");
                  }}
                />
              )}
              {view === "settings" && (
                <Settings
                  profile={profile}
                  onProfile={onProfile}
                  onRestart={() => {
                    if (watch.view?.state.active) {
                      setToast(t("먼저 야간 감시를 종료해 주세요.", "Stop your watch first."));
                      return;
                    }
                    store.reset();
                    resetJournal();
                    resetInbox();
                    resetTour();
                    onRestart();
                  }}
                  onClearChats={async () => {
                    if (remote && sessionToken()) {
                      try { await call("me/chats/clear", {}); }
                      catch { setToast(t("대화를 지우지 못했어요.", "Could not delete chats.")); return; }
                    }
                    stop();
                    setConversations([]);
                    setPrivateMsgs(null);
                    setActiveId(null);
                    setToast(t("모든 대화를 지웠어요", "All chats deleted"));
                  }}
                />
              )}
            </div>
          )}
          </Boundary>
        </main>

        {toast && <Toast key={toast}>{toast}</Toast>}
      </div>
    </AppCtx.Provider>
  );
}
