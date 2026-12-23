import { useSyncExternalStore } from "react";

/** "system" follows the device. The resolved value is written to <html data-theme>. */
export type Theme = "system" | "light" | "dark";

const KEY = "banns.theme.v1";
const subs = new Set<() => void>();
const media = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

function initial(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark" || saved === "system") return saved;
  } catch {
    /* storage unavailable */
  }
  // Banns lives on a dark screen; light is there for whoever prefers it.
  return "dark";
}

let theme: Theme = initial();

export const getTheme = () => theme;
export const isDark = () => (theme === "system" ? !!media?.matches : theme === "dark");

function apply() {
  if (typeof document === "undefined") return;
  const dark = isDark();
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#08080a" : "#ffffff");
}

apply();
media?.addEventListener?.("change", () => {
  if (theme !== "system") return;
  apply();
  subs.forEach((f) => f());
});

export function setTheme(next: Theme) {
  theme = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* keep in memory */
  }
  apply();
  subs.forEach((f) => f());
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    getTheme,
    getTheme,
  );
}
