import { createContext, useContext, useState, type ReactNode } from "react";
import { useLang } from "../i18n";
import type { Arm } from "@banns/watch/engine";
import { Call } from "./Call";
import { useNight } from "./client";

export type WatchDraft = { end: string; threshold: number; continuous?: boolean; arm?: Arm; delay?: 15 | 30 };
type Watch = ReturnType<typeof useNight> & {
  showScreen: boolean;
  setShowScreen: (open: boolean) => void;
  draft?: WatchDraft;
  setDraft: (draft?: WatchDraft) => void;
};
const Context = createContext<Watch | null>(null);

export function useWatch() {
  const client = useContext(Context);
  if (!client) throw new Error("WatchProvider missing");
  return client;
}

// A single controller persists across the app. Switching views must never restart a
// timer, unlock a server, or hide an incoming call.
export function WatchProvider({ children }: { children: ReactNode }) {
  useLang();
  const client = useNight();
  const [showScreen, setShowScreen] = useState(false);
  const [draft, setDraft] = useState<WatchDraft>();
  const { view, act, ask, error, stale } = client;
  return (
    <Context.Provider value={{ ...client, draft, setDraft, showScreen, setShowScreen }}>
      {children}
      {view?.call && <Call key={view.call.id} openScreen={() => setShowScreen(true)} v={view} act={act} ask={ask} error={error} stale={stale} />}
    </Context.Provider>
  );
}
