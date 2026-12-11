import { createContext, useContext } from "react";

export type Tab = "chat" | "today" | "connect";
export type Page = "portfolio" | "rules" | "lab" | "activity" | "tasks" | "companions" | "settings";
export type View = Tab | Page | "companion";

export type AppApi = {
  view: View;
  go: (v: View) => void;
  back: () => void;
  toast: (text: string) => void;
  /** Send a message to the assistant from anywhere and jump to the chat. */
  ask: (text: string) => void;
  name: string;
};

export const AppCtx = createContext<AppApi | null>(null);

export function useApp() {
  const a = useContext(AppCtx);
  if (!a) throw new Error("AppCtx missing");
  return a;
}
