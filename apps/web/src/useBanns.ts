import { useCallback, useEffect, useRef, useState } from "react";
import Anthropic from "@anthropic-ai/sdk";
import {
  type AgentEvent,
  type Approval,
  type Autonomy,
  type Bann,
  type BannDecision,
  type Planner,
  type Session,
  ScriptedPlanner,
  createSession,
} from "@banns/core";
import { ClaudePlanner } from "@banns/core/claude";
import { type Lang, translate } from "./i18n";

export type Mode = "scripted" | "claude";

interface Pending {
  bann: Bann;
  resolve: (a: Approval) => void;
}

const BASE = import.meta.env.BASE_URL;

export function useBanns(lang: Lang) {
  const langRef = useRef(lang);
  const [session, setSession] = useState<Session | null>(null);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [mode, setModeState] = useState<Mode>("scripted");
  const [claudeAvailable, setClaudeAvailable] = useState(false);
  const [autonomy, setAutonomyState] = useState<Autonomy>("balanced");
  const pending = useRef(new Map<string, Pending>());
  const planners = useRef<{ scripted: Planner; claude: ClaudePlanner | null }>({ scripted: new ScriptedPlanner(), claude: null });
  const sessionRef = useRef<Session | null>(null);

  const boot = useCallback(async (keepAutonomy?: Autonomy) => {
    pending.current.clear();
    const s = await createSession({
      approve: (bann) => new Promise<Approval>((resolve) => pending.current.set(bann.id, { bann, resolve })),
      settings: keepAutonomy ? { autonomy: keepAutonomy } : undefined,
    });
    s.agent.subscribe((e) => {
      setEvents((prev) => {
        const i = prev.findIndex((p) => p.id === e.id);
        if (i === -1) return [...prev, e];
        const next = prev.slice();
        next[i] = e;
        return next;
      });
      setTick((t) => t + 1);
    });
    s.agent.lang = langRef.current;
    sessionRef.current = s;
    setEvents([]);
    setSession(s);
    planners.current.claude?.reset();
    s.agent.say(translate(langRef.current, "welcome"));
  }, []);

  useEffect(() => {
    void boot();
    fetch(`${BASE}api/health`)
      .then((r) => (r.ok ? r.json() : { claude: false }))
      .then((h: { claude?: boolean }) => setClaudeAvailable(Boolean(h.claude)))
      .catch(() => setClaudeAvailable(false));
  }, [boot]);

  useEffect(() => {
    if (langRef.current === lang) return;
    langRef.current = lang;
    const s = sessionRef.current;
    if (!s) return;
    s.agent.lang = lang;
    // Before the first request, restart so the greeting matches the new language.
    if (!s.agent.audit.entries.some((e) => e.type === "user.message")) void boot(s.agent.settings.autonomy);
  }, [lang, boot]);

  const setMode = useCallback((m: Mode) => {
    if (m === "claude" && !planners.current.claude) {
      const client = new Anthropic({
        baseURL: new URL(`${BASE}api/anthropic`, window.location.href).toString().replace(/\/$/, ""),
        apiKey: "held-by-server",
        dangerouslyAllowBrowser: true,
        maxRetries: 1,
      });
      planners.current.claude = new ClaudePlanner({ client });
    }
    setModeState(m);
  }, []);

  const setAutonomy = useCallback((a: Autonomy) => {
    setAutonomyState(a);
    const s = sessionRef.current;
    if (s) s.agent.settings = { ...s.agent.settings, autonomy: a };
  }, []);

  const send = useCallback(
    async (text: string) => {
      const s = sessionRef.current;
      if (!s || !text.trim()) return;
      setBusy(true);
      try {
        s.agent.userSaid(text.trim());
        const planner = mode === "claude" && planners.current.claude ? planners.current.claude : planners.current.scripted;
        await planner.run(text.trim(), s.agent);
      } finally {
        setBusy(false);
        setTick((t) => t + 1);
      }
    },
    [mode],
  );

  const decide = useCallback(async (bann: Bann, decision: BannDecision) => {
    const s = sessionRef.current;
    const p = pending.current.get(bann.id);
    if (!s || !p) return;
    pending.current.delete(bann.id);
    const approval = await s.device.decide(bann, decision);
    p.resolve(approval);
  }, []);

  const isPending = useCallback((id: string) => pending.current.has(id), []);

  return {
    session,
    events,
    busy,
    tick,
    mode,
    setMode,
    claudeAvailable,
    autonomy,
    setAutonomy,
    send,
    decide,
    isPending,
    reset: () => boot(autonomy),
    bump: () => setTick((t) => t + 1),
  };
}

export type BannsState = ReturnType<typeof useBanns>;
