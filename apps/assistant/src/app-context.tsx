import { createContext, useContext } from "react";

export type Tab = "overview" | "chat" | "records";
export type Page = "trade" | "deposit" | "trades" | "watch" | "today" | "connect" | "watchHistory" | "watchInsights" | "portfolio" | "rules" | "lab" | "activity" | "tasks" | "companions" | "settings" | "inbox" | "journal" | "report" | "checkup";
export type View = Tab | Page | "companion";

export type AppApi = {
  view: View;
  go: (v: View) => void;
  back: () => void;
  toast: (text: string) => void;
  /** Send a message to the assistant from anywhere and jump to the chat. */
  ask: (text: string) => void;
  /** Opens the voice conversation from anywhere, as a new conversation. */
  talk: () => void;
  name: string;
  /** Underline terms in answers and explain them on tap. Off for experienced traders. */
  explain: boolean;
  /** Start the guided tour from the first step. */
  startTour: () => void;
};

export const AppCtx = createContext<AppApi | null>(null);

export function useApp() {
  const a = useContext(AppCtx);
  if (!a) throw new Error("AppCtx missing");
  return a;
}
