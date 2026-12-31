import { TradingDesk, useDeskDraft } from "./desk/TradingDesk";
import { CREW_KEY, loadCrew, type Person } from "./desk/crew";
import { ArrowLeft, House } from "lucide-react";
import { DotFace } from "./desk/dotFaces";
import { reviewQuote, isBuyRequest, sellSizes, type ReviewSource } from "./reviewQuote";
import "./reviewChat.css";
import { DECISION_KEY, ReviewSheet, useDecisions } from "./DecisionReview";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Boundary } from "./Boundary";
import { flushSync } from "react-dom";
import { opener } from "@banns/agent/record";
import { ask, describeEffect } from "./api";
import { call, sessionToken, useSession, type Me } from "./server";
import { invited } from "./invite";
import { DataSource } from "./source";
import { AppCtx, type AppApi, type Page, type Tab, type View } from "./app-context";
import { useBack, useBackDepth } from "./back";
import { Activity } from "./Activity";
import { CompanionView } from "./CompanionView";
import { CompanionsPage } from "./Companions";
import { Composer } from "./Composer";
import { LiveStage, TurnStage } from "./VoiceStage";
import { ConnectPage } from "./Connect";
import { Home } from "./Home";
import { Trade } from "./Wallet";
import { described, readTrades, refresh as refreshWallet, talkedOver, useWallet } from "./wallet-aster";
import { heldOpening } from "@banns/agent/walletview";
import { question } from "@banns/agent/order";
import { step, told, type Following } from "@banns/agent/act";
import type { Order } from "@banns/agent/aster";
import { ground, layOut, perform } from "./wallet-aster";
import { Inbox } from "./Inbox";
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
import { multiUser, remote } from "./night/client";
import { NightWatch, WatchTools } from "./night/NightWatch";
import { NOTE_KEY, Records, NoteEditor, conversationsFrom, type HistoryRow, type Principle } from "./Records";
import { DEFAULT, type Profile } from "./Onboarding";
import { ServerHome } from "./Account";
import { chartAsk } from "@banns/agent/market";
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

// Keep the role as it was when the question was asked, even after a team edit.
type Reviewer = Person & { source?: ReviewSource };
type ChatLog = Conversation & { reviewer?: Reviewer };
const canChatLocally = () => !remote && !sessionToken() && !import.meta.env.VITE_BANNS_API_URL;

function questionBody(text: string, reviewer?: Reviewer) {
  if (!reviewer) return text;
  const prefix = reviewer.name + " · " + reviewer.role + "\n" + reviewer.prompt + "\n";
  if (!text.startsWith(prefix)) return text;
  const body = text.slice(prefix.length).trim();
  return (reviewer.source ? body.replace(/\nBSC #\d+ · [^\n]+ · PancakeSwap V2 · [^\n]+$/u, "") : body) || text;
}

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
  const [profile, setProfile] = useState<Profile>(() => remote ? guest() : read<Profile>(PROFILE_KEY) ?? guest());
  return (
    <StoreProvider key={remote ? session ?? "guest" : "demo"} dailyLimit={profile.dailyLimit}>
      <WatchProvider>
        <Main
          profile={profile}
          onProfile={(p) => {
            if (!remote) write(PROFILE_KEY, p);
            setProfile(p);
          }}
          onRestart={() => {
            write(PROFILE_KEY, null);
            write(CHATS_KEY, null);
            write(NOTE_KEY, null);
            write(DECISION_KEY, null);
            write(CREW_KEY, null);
            setProfile(guest());
          }}
        />
      </WatchProvider>
    </StoreProvider>
  );
}

const TABS: Tab[] = ["chat", "overview", "records"];
const isTab = (v: View): v is Tab => (TABS as View[]).includes(v);
const VIEWS: View[] = ["trade", "records", "watch", "watchHistory", "watchInsights", "overview", "chat", "today", "connect", "portfolio", "rules", "lab", "activity", "tasks", "companions", "settings", "inbox", "journal", "report", "checkup"];
const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

type Nav = "fwd" | "back" | "tab";
type Transition = { finished: Promise<unknown> };
/** Changes the screen: a page slides over the one below it, tabs only cross-fade. Falls back to a plain change. */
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

function Main({ profile, onProfile, onRestart }: { profile: Profile; onProfile: (p: Profile) => void; onRestart: () => void }) {
  const store = useStore();
  const storeRef = useRef(store);
  storeRef.current = store;

  // Home-screen shortcuts open a screen directly (?view=today).
  const [stack, setStack] = useState<View[]>(() => {
    if (multiUser && invited && !sessionToken()) return ["chat", "connect"];
    const v = new URLSearchParams(window.location.search).get("view") as View | null;
    return v && v !== "companion" && VIEWS.includes(v) ? (isTab(v) ? [v] : [watchEntry ? "overview" : "chat", v]) : ["chat"];
  });
  const [desk, showDesk] = useState(() => !new URLSearchParams(location.search).has("view") && !(multiUser && invited && !sessionToken()));
  const deskDraft = useDeskDraft();
  const [crew, setCrew] = useState(() => loadCrew(!remote));
  const [tour, setTour] = useState<number | null>(null);
  const [draft, setDraft] = useState<{ text: string; n: number; team?:Person[] }>();
  const view = stack[stack.length - 1];
  const signedIn = multiUser && !!sessionToken();
  const lang = useLang();
  useEffect(() => {
    if (!signedIn) return;
    // Banns answers in the language this app is set to.
    void call<Me>("me").then((m) => m.lang !== lang && call("me/lang", { lang })).catch(() => undefined);
  }, [signedIn, lang]);
  const [features, setFeatures] = useState<{local?: boolean; voice?: boolean; koreanTts?: boolean; live?: boolean; line?: boolean}>({});
  const [ready, setReady] = useState<boolean | null>(null);
  const [conversations, setConversations] = useState<ChatLog[]>(() => remote ? [] : read<ChatLog[]>(CHATS_KEY) ?? []);
  const [notes, setNotes] = useState<Principle[]>(() => remote ? [] : read<Principle[]>(NOTE_KEY) ?? []);
  const [editor, setEditor] = useState<Partial<Principle> | null>(null);
  const recent = useMemo(() => [...conversations].sort((a,b) => b.at - a.at), [conversations]);
  const canSave = !remote || signedIn;
  const book = useDecisions(canSave);
  const noteRequest = useRef(0);
  async function refreshNotes() {
    if (!signedIn) return;
    const current = ++noteRequest.current;
    try {
      const data = await call<{ memories: Principle[] }>("me/memories");
      if (current === noteRequest.current) setNotes(data.memories);
    } catch { setToast(t("저장한 기준을 읽지 못했어요.", "Could not load principles.")); }
  }
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    call<{ messages: HistoryRow[]; ready: boolean; local?: boolean; voice?: boolean; koreanTts?: boolean; live?: boolean; line?: boolean }>("chat").then(data => {
      if (!live) return;
      setConversations(conversationsFrom(data.messages));
      setFeatures({local: data.local, voice: data.voice, koreanTts: data.koreanTts, live: data.live, line: data.line});
      setReady(data.ready);
    }).catch(() => { if (live) setReady(false); });
    return () => { live = false; };
  }, [signedIn]);
  useEffect(() => { if (signedIn && (view === "records" || view === "chat")) void refreshNotes(); }, [view, signedIn]);

  function persistNotes(next: Principle[]) {
    if (!remote) localStorage.setItem(NOTE_KEY, JSON.stringify(next));
    setNotes(next);
  }
  async function saveNote(body: string, id?: number) {
    if (!canSave) throw Error("unavailable");
    ++noteRequest.current;
    if (signedIn) persistNotes((await call<{ memories: Principle[] }>("me/memories/save", { body, id })).memories);
    else persistNotes(id === undefined ? [...notes, { id: Date.now(), created: Date.now(), body }] :
      notes.map(n => n.id === id ? { ...n, body } : n));
    setToast(t("내 기록에 저장했어요.", "Saved to Records."));
  }
  async function removeNote(id: number) {
    ++noteRequest.current;
    try {
      if (signedIn) await call("me/memories/delete", { id });
      persistNotes(notes.filter(n => n.id !== id));
    } catch { setToast(t("삭제하지 못했어요.", "Could not delete.")); }
  }
  const [activeId, setActiveId] = useState<string | null>(null);
  const { held, funded } = useWallet();
  /** What each conversation remembers between sentences: an order being put together, one laid out. */
  const following = useRef<{ thread: string | null; now: Following } | undefined>(undefined);
  /** The order laid out during a voice turn: shown on the voice screen. */
  const [stageCard, setStageCard] = useState<{ order: Order; words: string }>();
  // Banns should know the wallet before the first word, whichever screen that is said on.
  useEffect(() => { if (funded && !described()) void refreshWallet().then(() => readTrades()).catch(() => undefined); }, [funded]);
  const [privateMsgs, setPrivateMsgs] = useState<Msg[] | null>(null);
  const [companionId, setCompanionId] = useState(companions[0].id);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [voice, setVoice] = useState(false);
  /** The conversation a live call belongs to. Without one, voice runs turn by turn through the browser. */
  const [liveThread, setLiveThread] = useState<string>();
  useEffect(() => { if (!voice) { setLiveThread(undefined); setStageCard(undefined); } }, [voice]);
  function startVoice() {
    if (features.live && !isPrivate) setLiveThread(activeId ?? crypto.randomUUID());
    // The local voice takes seconds to prepare: there the greeting is only shown.
    else if ((!messages.length || held) && speech.speakerOn && !features.koreanTts) speech.say("hello", hello.text);
    else speech.prime();
    setVoice(true);
  }
  const orderCard = useRef<Extract<NonNullable<Msg["cards"]>[number], { type: "order" }> | undefined>(undefined);
  const talk = useRef(() => {});
  talk.current = () => {
    go("chat");
    if (held) { setPrivateMsgs(null); setActiveId(null); }
    if (!features.live || isPrivate) return startVoice();
    setActiveId(null);
    setLiveThread(crypto.randomUUID());
    setVoice(true);
  };
  /** The talk was about an order that is still waiting: back to the choice, not to the transcript. */
  function decide() {
    if (!held) return false;
    talkedOver();
    setActiveId(null);
    go("trade");
    return true;
  }
  /** What was said on the call is in the server's history by now: show it as the conversation it was. */
  async function endLive(failed?: boolean) {
    const thread = liveThread;
    setVoice(false);
    const back = decide();
    if (failed) setToast(t("통화가 끊겼어요. 여기서 이어서 얘기해요.", "The call dropped. Let’s carry on here."));
    try {
      const { messages } = await call<{ messages: HistoryRow[] }>("chat");
      const all = conversationsFrom(messages);
      setConversations(all);
      if (!back && all.some(c => c.id === thread)) setActiveId(thread!);
      void refreshNotes();
    } catch { setToast(t("통화 내용을 불러오지 못했어요.", "Could not load the call.")); }
  }
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const run = useRef(0);
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);
  const speech = useSpeech(features.voice, features.koreanTts);
  useEffect(() => { speech.setSpeakerOn(profile.voiceReply ?? true); }, [profile.voiceReply]);
  const speakReplies = useRef(false);
  speakReplies.current = voice && speech.speakerOn;
  const watch = useWatch();
  useEffect(() => {
    if (!watch.showScreen) return;
    setSidebarOpen(false);
    setTour(null);
    showDesk(false);
    setStack(["overview", "watch"]);
    watch.setShowScreen(false);
  }, [watch.showScreen, watch.setShowScreen]);
  const callId = watch.view?.call?.id;
  const inCall = useRef(false);
  inCall.current = callId !== undefined;
  useEffect(() => {
    if (callId !== undefined) {
      showDesk(false);
      setVoice(false);
      speech.stop();
    }
  }, [callId]);
  useEffect(() => {
    const onPush = (e: MessageEvent) => {
      if (e.data?.type !== "banns-open-watch") return;
      setSidebarOpen(false);
      setTour(null);
      showDesk(false);
      setStack(["overview", "watch"]);
    };
    navigator.serviceWorker?.addEventListener("message", onPush);
    return () => navigator.serviceWorker?.removeEventListener("message", onPush);
  }, []);

  const isPrivate = privateMsgs !== null;
  /** What Banns says first: about a decision that is ready to look back on, or simply hello. */
  const hello = held ? { due: false, text: heldOpening(getLang()) } : opener(isPrivate ? [] : book.items, book.now, getLang());
  const active = conversations.find((c) => c.id === activeId) ?? null;
  const messages = isPrivate ? privateMsgs : active?.messages ?? [];
  const reviewer = !isPrivate && view === "chat" ? active?.reviewer : undefined;
  const deskDiscussion = view === "chat" && !!(reviewer || draft?.team?.length);

  useEffect(() => {
    if (!remote && !streamingId) write(CHATS_KEY, conversations);
  }, [conversations, streamingId]);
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
    withTransition(isTab(v) && isTab(view) ? "tab" : "fwd", () => {
      setSidebarOpen(false);
      setStack((s) => (isTab(v) ? [v] : s[s.length - 1] === v ? s : [...s, v]));
    });
  };
  const back = () => withTransition("back", () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : ["chat"])));

  // The phone's back button: pages first, then a tab returns to the first one, then it leaves the app.
  function returnHome() {
    setVoice(false);
    setSidebarOpen(false);
    speech.stop();
    setTour(null);
    setStack(["chat"]);
    showDesk(true);
  }
  useBackDepth(desk ? 0 : stack.length, () => stack.length > 1 ? back() : returnHome());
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
    inFlight.current?.abort();
    inFlight.current = null;
    run.current += 1;
    setStreamingId(null);
  }

  async function send(text: string, opts: { voice?: boolean; into?: string; fresh?: boolean; review?: Reviewer } = {}) {
    const trimmed = text.trim();
    // A fresh desk question has already cancelled any previous stream via newChat().
    if (!trimmed || (streamingId && !(opts.fresh && opts.review))) return;
    if (signedIn && !ready) {
      setToast(t("AI 대화 연결을 확인해 주세요.", "Check the AI connection."));
      return;
    }
    if (trimmed.length > 2000) { setToast(t("2,000자 이내로 입력해 주세요.", "Limit messages to 2,000 characters.")); return; }
    if (remote && !sessionToken() && (multiUser || watch.view?.state.mode !== "demo")) {
      go(multiUser ? "connect" : "watch");
      return;
    }
    const mine = ++run.current;
    const request = new AbortController();
    inFlight.current = request;
    setDraft(undefined);
    // "fresh" starts a new conversation no matter which one was open when the caller was created.
    let convId = opts.fresh ? null : (opts.into ?? activeId);
    const priv = isPrivate && !opts.into && !opts.fresh;
    if (!priv && !convId) {
      convId = remote ? crypto.randomUUID() : uid();
      const subject = opts.review ? questionBody(trimmed, opts.review).split("\n")[0] : trimmed;
      const title = subject.length > 24 ? `${subject.slice(0, 24)}…` : subject;
      setConversations((list) => [{ id: convId!, title, at: Date.now(), voice: opts.voice, reviewer: opts.review, messages: [] }, ...list]);
      setActiveId(convId);
    }
    if (!priv) setConversations(list => list.map(c => c.id === convId ? { ...c, at: Date.now() } : c));
    setStack(["chat"]);
    setSidebarOpen(false);
    const replyId = uid();
    const mode = "fast";
    // What a sentence does is decided by fixed rules on this device, where the wallet is: it lays out an
    // order, sends it, closes a position, rests or drops it. Said or typed, it is done at once.
    const before = following.current?.thread === convId ? following.current.now : {};
    // A desk review never invokes the wallet's order interpreter.
    const stepped = opts.review || priv || !funded ? { now: {} as Following, act: undefined } : step(before, trimmed, ground());
    following.current = { thread: convId, now: stepped.now };
    const act = stepped.act;
    if (act) {
      const mineMsg = { id: uid(), role: "user" as const, text: trimmed, voice: opts.voice };
      const answer = (text: string, cards?: Msg["cards"]) => {
        writeMessages((m) => [...m.filter((x) => x.id !== replyId && x.id !== mineMsg.id), mineMsg, { id: replyId, role: "assistant", text, mode, cards }], convId, priv);
        if (opts.voice && speakReplies.current && !inCall.current) speech.say(replyId, text);
      };
      if (act.do === "ask") return answer(question(act.slot, act.draft, getLang()));
      if (act.do === "lay") {
        const card = { type: "order" as const, order: act.order as Order, words: act.words };
        // In a voice turn the card comes up on the voice screen itself.
        if (voice) setStageCard(card);
        if (!signedIn) return answer(t("이렇게 정리했어요.", "Here it is, laid out."), [card]);
        layOut(card.order);
        orderCard.current = card;
      } else {
        writeMessages((m) => [...m, mineMsg, { id: replyId, role: "assistant", text: "", mode }], convId, priv);
        setStreamingId(replyId);
        const outcome = await perform(act);
        if (outcome.did !== "sent" && outcome.did !== "held" && outcome.did !== "failed") setStageCard(undefined);
        setStreamingId((id) => (id === replyId ? null : id));
        return answer(told(outcome, getLang()));
      }
    }
    const laidCard = opts.review ? undefined : orderCard.current;
    if (!opts.review) orderCard.current = undefined;
    const asked = laidCard || opts.review ? undefined : chartAsk(trimmed);
    writeMessages(
      (m) => [...m, { id: uid(), role: "user", text: trimmed, voice: opts.voice }, { id: replyId, role: "assistant", text: "", mode, ...(laidCard ? { cards: [laidCard] } : asked ? { cards: [{ type: "chart" as const, ...asked }] } : {}) }],
      convId,
      priv,
    );
    setStreamingId(replyId);
    const aloud = () => !!opts.voice && speakReplies.current && !inCall.current;
    let shown = "";
    const onText = (part: string) => {
      if (run.current !== mine) return;
      shown += part;
      const now = shown;
      writeMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: now } : x)), convId, priv);
      if (aloud()) speech.feed?.(replyId, part);
    };
    let reply: Awaited<ReturnType<typeof ask>>;
    try {
      const question = questionBody(trimmed, opts.review);
      const source = opts.review?.source;
      const priceQuestion = sellSizes(question).length > 0 || /WBNB|매도|시세|수령액|가격 영향|가격 비교|slippage|sell price|price impact/i.test(question);
      const useQuote = source && (priceQuestion || isBuyRequest(question));
      const result: typeof reply | Promise<typeof reply> =
        useQuote ? { text: reviewQuote(question, source), mode } :
        opts.review && !source && priceQuestion ? {
          text: t("이 대화에는 시세가 첨부되지 않았습니다. 업무 공간에서 시세 첨부를 켜면 WBNB 매도 수령액과 가격 영향을 계산할 수 있습니다.",
                  "There’s no quote in this conversation. Enable Attach quote in the workspace to estimate WBNB sale proceeds and price impact."),
          mode,
        } : ask(trimmed, { signal: request.signal, onText, store: storeRef.current, expert: false, name: profile.name, thread: convId ?? undefined, private: priv, useServer: signedIn,
        history: opts.fresh ? [] : priv ? privateMsgs ?? [] : conversations.find(c => c.id === convId)?.messages,
        principles: priv ? [] : notes.map(n => n.body),
      });
      [reply] = await Promise.all([result, sleep(150)]);
    } catch (e) {
      if (!opts.review) layOut();
      if (run.current !== mine) return;
      writeMessages((m) => m.map((x) => (x.id === replyId ? { ...x, failed: true } : x)), convId, priv);
      setStreamingId(null);
      return;
    }
    if (run.current !== mine) return;
    const full = reply.text;
    for (let i = shown ? full.length : 0; i < full.length; ) {
      i = Math.min(full.length, i + Math.max(4, Math.ceil(full.length / 45)));
      const part = full.slice(0, i);
      writeMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: part, seconds: reply.seconds } : x)), convId, priv);
      await sleep(16);
      if (run.current !== mine) return;
    }
    const expiresAt = Date.now() + APPROVAL_WINDOW;
    if (!opts.review) layOut();
    const cards = laidCard ? [laidCard] : reply.cards?.map((c) => (c.type === "approval" ? { ...c, approval: { ...c.approval, expiresAt } } : c));
    writeMessages((m) => m.map((x) => (x.id === replyId ? { ...x, ...reply, cards, id: replyId, role: "assistant" } : x)), convId, priv);
    setStreamingId(null);
    if (reply.actions?.some(a => a.startsWith("remember "))) void refreshNotes();
    if (aloud()) {
      if (shown && speech.feed) speech.feed(replyId, "", true);
      else speech.say(replyId, full);
    }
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
    setDraft(undefined);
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
    setDraft(undefined);
    speech.stop();
    setPrivateMsgs(null);
    setActiveId(null);
    setVoice(false);
    setStack(["chat"]);
    setSidebarOpen(false);
  }

  function togglePrivate() {
    stop();
    setDraft(undefined);
    setVoice(false);
    speech.stop();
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
      talk: () => talk.current(),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, profile.name, profile.experience, streamingId, activeId, isPrivate, voice, ready, notes],
  );

  const companion = companions.find((c) => c.id === companionId)!;
  const empty = view === "chat" && messages.length === 0;

  const pageTitle: Record<Page, string> = {
    trade: t("매매", "Trade"),
    watch: t("야간 감시", "Night watch"),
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

  if (desk && callId === undefined && !watch.showScreen) {
    return <AppCtx.Provider value={app}>
      <TradingDesk draft={deskDraft} directChat={canChatLocally()} settings={crew} save={setCrew} book={book} recent={isPrivate ? [] : recent} canSave={canSave} ready={!!(signedIn && ready)}
        open={v => {
          showDesk(false);
          setStack(isTab(v) ? [v] : ["overview", v]);
        }}
        chat={(text, team, sendNow = false, source?: ReviewSource) => {
          showDesk(false);
          if (multiUser && !(signedIn && ready)) return setStack(["chat", "connect"]);
          newChat();
          if (sendNow && team.length === 1 && canChatLocally() && text.trim() && text.length <= 2000) {
            void send(text, { fresh: true, review: { ...team[0], source } });
          } else {
            setDraft({text, team, n:Date.now()});
          }
        }}
        resume={id => {showDesk(false); openConversation(id);}}/>
      {book.seed && <ReviewSheet book={book} close={() => book.edit(undefined)} saved={() => book.edit(undefined)}/>}
    </AppCtx.Provider>;
  }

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
          onPrivate={remote ? undefined : () => { setSidebarOpen(false); go("chat"); if (!isPrivate) togglePrivate(); }}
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

        <DesktopRail home={returnHome} menu={() => setSidebarOpen(true)} recent={isPrivate ? [] : recent} active={activeId} resume={openConversation} start={newChat}/>
        {book.seed && <ReviewSheet book={book} close={() => book.edit(undefined)} saved={() => {
          book.edit(undefined);
          setToast(t("내 기록에 저장했어요.", "Saved to Records."));
        }}/>}
        {editor && <NoteEditor seed={editor} close={() => setEditor(null)} save={saveNote}/>}
        <main data-discussion={deskDiscussion || undefined} className={"main" + (empty ? " partner-start" : "") + (voice && view === "chat" ? " on-voice" : "")}>
          <header className="topbar">
            <button className="ds-return" aria-label={t("팀 홈", "Team home")} onClick={returnHome}>
              {deskDiscussion ? <><ArrowLeft size={18}/>{t("워크스페이스", "Workspace")}</> : <House size={19}/>}
            </button>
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
              {view !== "chat" && <h1 className="desk-title">{view === "records" ? t("내 기록", "Records") : t("에이전트", "Agent")}</h1>}
              <nav className="tabs" aria-label={t("화면", "Screens")}>
                {(
                  [
                    ["chat", t("대화", "Talk")],
                    ["overview", t("에이전트", "Agent")],
                    ["records", t("내 기록", "Records")],
                  ] as [Tab, string][]
                ).map(([v, label]) => (
                  <button key={v} aria-current={view === v ? "page" : undefined} onClick={() => go(v)}>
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
            ) : isPrivate && view === "chat" ? (
              <button
                className="round-btn is-on"
                aria-label={t("비공개 채팅 끄기", "Leave private chat")}
                onClick={togglePrivate}
              >
                <IconGhost />
              </button>
            ) : view === "today" && multiUser ? (
              <button className="round-btn" aria-label={t("연결", "Account")} onClick={() => go("connect")}><IconMenu /></button>
            ) : tab && !empty ? (
              <button className="round-btn" aria-label={t("새 대화", "New chat")} onClick={newChat}>
                <IconCompose />
              </button>
            ) : (
              <span className="round-spacer" />
            )}
          </header>
          {view === "chat" ? <div className={"chat-mode" + (multiUser && signedIn && ready ? " sr-only" : "")} role="status">
            {reviewer && (
              <div className="reviewer-profile">
                <span aria-hidden="true"><DotFace face={reviewer.face} /></span>
                <strong>{reviewer.name}</strong>
                <span>{reviewer.role}</span>
              </div>
            )}
            {multiUser ? signedIn ? ready ? features.local ? t("로컬 AI 대화", "Local AI chat") : t("AI 대화", "AI chat") : t("AI 연결 대기", "AI pending") : t("로그인 전", "Signed out")
              : isPrivate ? t("비공개 · 예시 답변", "Private · Sample replies")
              : t("예시 답변", "Sample replies")}
          </div> : view !== "records" && view !== "overview" && view !== "trade" && <DataSource />}
          {!view.startsWith("watch") && view !== "overview" && (
            <NightLink />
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
          {view === "chat" && voice && (liveThread
            ? <LiveStage thread={liveThread} done={endLive} fallback={() => {
                setLiveThread(undefined);
                setToast(t("실시간 음성에 연결하지 못해 이 기기의 음성으로 이어가요.", "Live voice is unavailable. Using this device’s voice."));
              }}/>
            : <TurnStage speech={speech} busy={!!streamingId} card={stageCard}
                mine={messages.filter(m => m.role === "user").at(-1)?.text ?? ""} banns={messages.length ? messages.at(-1)!.role === "assistant" ? messages.at(-1)!.text : "" : hello.text}
                onSay={(x) => void send(x, { voice: true })}
                onExit={() => { setVoice(false); speech.stop(); stop(); decide(); }}/>)}
          {view === "chat" && !voice && (
            <>
              <div className="scroll">
                {empty ? (
                  <Home team={draft?.team} due={book.due.length} hello={hello} review={() => go("records")} isPrivate={isPrivate} startVoice={startVoice} signedIn={signedIn} ready={ready} connect={() => go("connect")}/>
                ) : (
                  <Thread
                    opening={reviewer && messages[0] ? questionBody(messages[0].text, reviewer) : undefined}
                    messages={messages}
                    onPlan={isPrivate || !canSave ? undefined : thesis => book.edit({thesis})}
                    onOffer={isPrivate || !canSave ? undefined : async (m, keep) => {
                      try { if (keep && m.offer) await saveNote(m.offer); }
                      catch { setToast(t("저장하지 못했어요.", "Could not save.")); return; }
                      writeMessages(list => list.map(x => x.id === m.id ? { ...x, offer: undefined } : x), activeId, false);
                    }}
                    streamingId={streamingId}
                    speakingId={speech.currentId}
                    onSpeak={(m) => speech.say(m.id, m.text)}
                    onRetry={(m) => {
                      const idx = messages.findIndex((x) => x.id === m.id);
                      const prev = messages[idx - 1];
                      if (!prev) return;
                      // An answer that never came is replaced, not stacked under a second copy of the question.
                      if (!m.text && !m.cards?.length) writeMessages((list) => list.filter((x) => x.id !== m.id && x.id !== prev.id), activeId, isPrivate);
                      void send(prev.text, reviewer && canChatLocally() ? { review: reviewer } : {});
                    }}
                    onApprove={approve}
                    onObject={object}
                    // With a real model, a suggested next step is model output: it goes into the box for the
                    // user to send as their own words, never straight to the assistant as if they had said it.
                    onAsk={(q) => (sessionToken() ? setDraft((d) => ({ text: q, n: (d?.n ?? 0) + 1 })) : void send(q))}
                  />
                )}
              </div>
              {(!multiUser || (signedIn && ready)) && <div className="dock">
                <Composer key={isPrivate ? "private" : activeId ?? "fresh"}
                  dark={isPrivate}
                  busy={!!streamingId}
                  speech={speech}
                  onSend={(x) => void send(x, reviewer && canChatLocally() ? { review: reviewer } : {})}
                  onStop={stop}
                  onVoice={empty && !isPrivate ? undefined : startVoice}
                  draft={draft}
                />
              </div>}
            </>
          )}

          {view !== "chat" && (
            <div className="scroll" key={view} ref={scroller} onScroll={(e) => (scrollAt.current[view] = e.currentTarget.scrollTop)}>
              {view.startsWith("watch") && <NightWatch />}
              {view === "trade" && <Trade speech={speech} ownVoice={signedIn && !!features.line} onTalk={!multiUser || (signedIn && ready) ? () => talk.current() : undefined}/>}
              {view === "overview" && <Overview book={book} canSave={canSave}/>}
              {view === "records" && <Records book={book} notes={notes} edit={setEditor} remove={removeNote} chats={recent} open={openConversation} canSave={canSave}/>}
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
                    setNotes([]);
                    setConversations([]);
                    newChat();
                    store.reset();
                    resetJournal();
                    resetInbox();
                    resetTour();
                    setCrew({ count:5, overrides:{} });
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
