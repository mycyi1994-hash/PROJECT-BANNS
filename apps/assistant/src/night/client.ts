import { useEffect, useRef, useState } from "react";
import { getLang, t } from "../i18n";
import { DEMO_MARK, change, create, rebase, stepDemo, type Action, type Session, type View } from "@banns/watch/session";
import { onScale, scaleOf } from "../prices";
import { FRESH, prune } from "@banns/watch/engine";
import { acknowledges, answer, answersTalk, classify, closing, explains, sinceAlert, talkNext, talkPending, talkStart, weighs, type TalkThrough } from "@banns/watch/voice";
import { logout, setSession, sessionToken, useSession } from "../server";

const params = new URLSearchParams(location.search);
export const standalone = document.documentElement.dataset.export === "demo";
export const remote = !standalone && (document.documentElement.dataset.server === "1" || params.get("server") === "1");
export const multiUser = remote && document.documentElement.dataset.multi === "1";
export const nano = params.get("ref") === "nano";

/** How long silence (or a frozen watch) lasts before the app says tonight's call may not come. */
const DOWN = 30000;
const key = standalone ? "banns.night.preview.v1" : "banns.night.demo.v1";
/** The demo watch's mark price: the sample price moved to the live BTC price, as the chat's sample position is. */
export const demoBase = () => Math.round(DEMO_MARK * scaleOf("BTC"));
function restore(): Session {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "null");
    if (data?.state.mode === "demo" && Array.isArray(data.state.records)) {
      if (data.state.active && Date.now() - data.state.now > 5000) change(data, { type: "stop" }, Date.now());
      prune(data.state, Date.now());
      rebase(data, demoBase());
      return data;
    }
  } catch {
    /* unavailable storage */
  }
  return create("demo", Date.now(), getLang(), demoBase());
}
/** This browser's id on a demo server, so each visitor gets a watch of their own there. Not a secret. */
function visitor() {
  try {
    let id = localStorage.getItem("banns.visitor.v1");
    if (!id) localStorage.setItem("banns.visitor.v1", (id = crypto.randomUUID()));
    return id;
  } catch {
    return "";
  }
}
export type Act = (action: Action) => Promise<boolean>;
export function useNight() {
  const [view, setView] = useState<View | undefined>(() => (remote ? undefined : restore()));
  const [locked, setLocked] = useState(false),
    [stale, setStale] = useState(false);
  // Longer than a blip: the server has not answered, or its watch has not moved, for DOWN ms.
  const [down, setDown] = useState(false);
  const heard = useRef(Date.now()),
    moved = useRef({ at: Date.now(), now: 0 });
  // On a multi-user server: what the user still has to connect before their watch can run.
  const [setup, setSetup] = useState(false);
  const waiting = useRef(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const owner = useRef(remote ? (sessionToken() ?? "") : ""),
    current = useRef(view),
    revision = useRef(0),
    sending = useRef(false),
    talking = useRef<{ id: number; talk: TalkThrough; done?: boolean } | undefined>(undefined);
  const put = (v: View, requestedAt = Date.now()) => {
    current.current = v;
    // A talk-through belongs to one call; a recall for the same incident starts fresh.
    if (!v.call) talking.current = undefined;
    setView(v);
    if (remote) {
      const at = Date.now();
      heard.current = at;
      if (v.state.now !== moved.current.now) {
        // Use the request start as a conservative bound, including a slow round trip.
        const lag = Math.max(0, (v.serverNow ?? v.state.now) - v.state.now);
        moved.current = { at: requestedAt - lag, now: v.state.now };
      }
      const age = Math.max(at - moved.current.at, (v.serverNow ?? v.state.now) - v.state.now);
      setDown(v.state.active && age > DOWN);
      setStale(v.state.active && (age > FRESH || (!!v.state.current && age + v.state.now - v.state.current.at > FRESH)));
    } else setStale(false);
    if (!remote)
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* memory only */
      }
  };
  async function api(path: string, input?: unknown) {
    const r = await fetch("/api/night/" + path, {
      method: input ? "POST" : "GET",
      cache: "no-store",
      redirect: "error",
      headers: {
        ...(owner.current ? { Authorization: "Bearer " + owner.current } : {}),
        ...(visitor() ? { "X-Banns-Visitor": visitor() } : {}),
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(5500),
      body: input ? JSON.stringify(input) : undefined,
    });
    if (r.status === 401) {
      if (owner.current && owner.current === sessionToken()) setSession(null);
      owner.current = "";
      current.current = undefined;
      setView(undefined);
      setLocked(true);
      throw Error("locked");
    }
    if (!r.headers.get("content-type")?.includes("application/json")) throw Error("offline");
    const result = await r.json();
    if (!r.ok) throw Error(result.error);
    return result;
  }
  // The live BTC price arrives after the first paint: move an idle demo to it once it does.
  useEffect(() => {
    if (remote) return;
    const off = onScale(() => {
      const v = current.current;
      if (!v) return;
      const next = structuredClone(v);
      if (rebase(next, demoBase())) put(next);
    });
    return () => void off();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Signing up on a multi-user server unlocks the watch with the same session.
  const session = useSession();
  useEffect(() => {
    if (!remote || !session || session === owner.current) return;
    owner.current = session;
    setLocked(false);
  }, [session]);
  const update = async () => {
    if (sending.current) return;
    if (!remote) {
      const b = current.current;
      if (!b?.state.active) return;
      const v = structuredClone(b);
      stepDemo(v, Math.max(v.state.now + 1000, Date.now()));
      put(v);
      return;
    }
    const id = ++revision.current;
    const requestedAt = Date.now();
    try {
      const v = await api("state");
      if (id === revision.current) {
        put(v, requestedAt);
        setLocked(false);
        waiting.current = false;
        setSetup(false);
      }
    } catch (e) {
      const code = (e as Error).message;
      if (id !== revision.current) return;
      waiting.current = code === "setup";
      setSetup(code === "setup");
      if (code !== "locked" && code !== "setup") {
        setStale(true);
        setDown(Date.now() - heard.current > DOWN);
      }
    }
  };
  useEffect(() => {
    const watchdog = remote && window.setInterval(() => {
      const state = current.current?.state;
      if (!state?.active) return;
      const age = Date.now() - moved.current.at;
      if (age + state.now - (state.current?.at ?? state.now) > FRESH) setStale(true);
      if (age > DOWN) setDown(true);
    }, 500);
    let timer: number,
      closed = false;
    const poll = async () => {
      if (!locked) await update();
      // Until the account is connected there is nothing to watch: check now and then, not every second.
      if (!closed) timer = window.setTimeout(poll, waiting.current ? 15000 : 1000);
    };
    void poll();
    const refresh = () => {
      if (!document.hidden && remote && !locked) void update();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      closed = true;
      if (watchdog) clearInterval(watchdog);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [locked]);
  const fail = (e: unknown) => {
    const code = (e as Error).message;
    const msg: Record<string, string> = {
      probe: t("연결 확인을 다시 실행하세요.", "Run the account check again."),
      code: t("통화 번호가 일치하지 않아요.", "Call number did not match."),
      push: t("이 기기에서 푸시를 먼저 연결해 주세요.", "Enable push on this device first."),
      locked: t("서버 접속 코드를 확인하세요.", "Check your access token."),
      policy: t("기준은 1~3% 사이로 설정하세요.", "Choose a limit from 1 to 3%."),
      sample: t("0보다 큰 가격을 입력하세요.", "Enter prices above zero."),
      call: t("통화 상태가 변경됐어요. 다시 확인해 주세요.", "Call status changed. Please check again."),
    };
    setError(
      msg[code] ??
        t(
          "요청을 완료하지 못했어요. 연결과 현재 상태를 확인하세요.",
          "Request failed. Check the connection and watch status.",
        ),
    );
  };
  const act: Act = async (action) => {
    if (sending.current || !current.current) return false;
    sending.current = true;
    setBusy(true);
    setError("");
    const version = ++revision.current;
    try {
      if (remote) {
        const requestedAt = Date.now();
        const result = await api("action", action);
        if (version !== revision.current) return false;
        put(result, requestedAt);
      } else {
        const v = action.type === "erase" ? create("demo", Date.now(), getLang(), demoBase()) : structuredClone(current.current);
        if (action.type !== "erase") change(v, action, Math.max(Date.now(), v.state.now));
        put(v);
      }
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const ask = async (text: string, id: number): Promise<string> => {
    const v = current.current;
    if (!v || v.call?.stage !== "talk" || v.call.id !== id) throw Error("call");
    if (remote) return (await api("question", { text, id })).text;
    // Same rule as the phone: a short "got it" acknowledges, says goodbye and hangs up.
    if (acknowledges(text)) {
      if (v.state.open === id) await act({ type: "ack", id });
      const after = current.current?.state.records.find((r) => r.id === id);
      window.setTimeout(() => {
        if (current.current?.call?.id === id) void act({ type: "hangup", id });
      }, 2500);
      return after?.acknowledged !== undefined
        ? closing(after, getLang())
        : getLang() === "ko"
          ? "알겠어요. 끊을게요."
          : "All right. Goodbye.";
    }
    // The same talk-through as on the phone.
    const lang = getLang();
    const t = talking.current?.id === id && !talking.current.done ? talking.current : undefined;
    const term = explains(text, lang);
    if (term) return t ? term + talkPending(t.talk, lang) : term;
    if (t && answersTalk(text)) {
      const step = talkNext(t.talk, text, lang);
      if (step.done) t.done = true;
      return step.words;
    }
    const kind = classify(text),
      r = v.state.records.find((x) => x.id === id);
    if (kind === "trade" && weighs(text) && talking.current?.id !== id) {
      const start = talkStart(text, lang);
      talking.current = { id, talk: start.talk };
      return start.words;
    }
    const words = answer(v.state, kind, v.state.now, r, getLang());
    const since = kind === "now" ? sinceAlert(v.state, v.state.now, r, getLang()) : undefined;
    const said = since ? words + " " + since : words;
    return t ? said + talkPending(t.talk, lang) : said;
  };
  const inspect = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    const version = ++revision.current;
    try {
      const result = await api("inspect", {});
      if (version === revision.current) put(result);
    } catch (e) {
      fail(e);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const subscribe = async () => {
    try {
      if (!view?.config?.vapid || !("PushManager" in window) || !("Notification" in window)) throw Error("push");
      if ((await Notification.requestPermission()) !== "granted") throw Error("push");
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) => setTimeout(() => reject(Error("push")), 6000)),
      ]);
      const subscription =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: view.config.vapid }));
      await api("push", subscription.toJSON());
      await update();
    } catch {
      setError(
        t(
          "푸시 등록 실패. HTTPS와 알림 권한을 확인하세요. iPhone은 홈 화면에 추가한 앱에서 실행하세요.",
          "Push unavailable. Check HTTPS, notification permission and home screen installation on iPhone.",
        ),
      );
    }
  };
  function lock() {
    if (multiUser) { void logout(); return; }
    ++revision.current;
    owner.current = "";
    current.current = undefined;
    setView(undefined);
    setLocked(true);
  }
  return {
    view: stale && view ? { ...view, state: { ...view.state, current: undefined, health: "degraded" as const } } : view,
    locked,
    setup,
    stale,
    down,
    busy,
    act,
    ask,
    inspect,
    subscribe,
    /** Ask the server again now, e.g. right after the last setup step was finished. */
    refresh: update,
    error,
    setError,
    lock,
    login: async (value: string) => {
      owner.current = value.trim();
      setError("");
      await update();
      if (!current.current && !owner.current) fail(Error("locked"));
    },
  };
}
