import { useEffect, useState, useSyncExternalStore } from "react";
import type { ChartView } from "@banns/agent/market";

/* ------------------------------------------------------------------ *
 * The multi-user assistant server, when the app is served from one.   *
 * A passkey or a wallet signature opens a session.                    *
 * Only the session token is retained on this device.                  *
 * ------------------------------------------------------------------ */

const KEY = "banns.server.v1";
const listeners = new Set<() => void>();
let cached: string | null | undefined;

export function sessionToken(): string | null {
  if (cached === undefined)
    try {
      cached = localStorage.getItem(KEY);
    } catch {
      cached = null;
    }
  return cached;
}
export function setSession(token: string | null) {
  cached = token;
  try {
    if (token) localStorage.setItem(KEY, token);
    else localStorage.removeItem(KEY);
  } catch {
    /* memory only */
  }
  listeners.forEach((f) => f());
}
if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("storage", e => {
  if (e.key !== KEY && e.key !== null) return;
  cached = undefined;
  listeners.forEach(f => f());
});
export function useSession() {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    sessionToken,
    () => null,
  );
}

export class ServerError extends Error {}

export async function call<T = any>(path: string, body?: unknown, cancel?: AbortSignal): Promise<T> {
  const token = sessionToken();
  const r = await fetch("/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    redirect: "error",
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}), "Content-Type": "application/json" },
    signal: AbortSignal.any([AbortSignal.timeout(path === "chat" ? 285000 : 15000), ...(cancel ? [cancel] : [])]),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.headers.get("content-type")?.includes("application/json")) throw new ServerError("offline");
  const json = await r.json();
  if (r.status === 401 && token && token === sessionToken()) setSession(null);
  if (!r.ok) throw new ServerError(json.error ?? "request");
  return json as T;
}

/** A chat reply as it is written: each checked sentence goes to `onText`, then the whole reply comes back. */
export async function converse(body: { text: string; thread?: string; wallet?: object }, onText: (text: string) => void, cancel?: AbortSignal): Promise<ChatReply> {
  const token = sessionToken();
  const r = await fetch("/api/chat", {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}), "Content-Type": "application/json", Accept: "text/event-stream" },
    signal: AbortSignal.any([AbortSignal.timeout(285000), ...(cancel ? [cancel] : [])]),
    body: JSON.stringify(body),
  });
  if (r.status === 401 && token && token === sessionToken()) setSession(null);
  if (!r.ok || !r.body) throw new ServerError((await r.json().catch(() => ({}))).error ?? "request");
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  for (let rest = ""; ; ) {
    const { done, value } = await reader.read();
    if (done) throw new ServerError("chat");
    const events = (rest + value).split("\n\n");
    rest = events.pop()!;
    for (const e of events) {
      const data = JSON.parse(e.replace(/^data: /, "")) as { text?: string; reply?: ChatReply; error?: string };
      if (data.error) throw new ServerError(data.error);
      if (data.text) onText(data.text);
      if (data.reply) return data.reply;
    }
  }
}

export type Me = {
  id: number;
  tz?: string;
  vault: string;
  owner: string;
  lang: "ko" | "en";
  phone?: string;
  binance: boolean;
  /** Whether Face ID sign-in is on. */
  passkey: boolean;
  /** The server's public IP, for the Binance key's IP allowlist. */
  serverIp?: string;
  /** The agent address this server uses for this user's vault. */
  agent?: string;
  missing: string[];
};
export type ChatReply = { text: string; verified: boolean; offer?: string; charts?: ChartView[]; actions: { tool: string; state: string; summary?: string }[] };
export type Brief = {
  id: number;
  at: number;
  kind: string;
  text: string;
  opened?: number;
  market?: { symbol: string; price: number; changePct: number }[];
  suggestions: { id: string; change?: { delay: 30 }; text: string }[];
};

/**
 * Same texts the server checks (apps/server/src/join.ts). `site` is the host the app was loaded from:
 * the server accepts only its own, so a signature asked for by another site cannot be used here.
 */
export async function joinMessage(vault: string, invite: string, issued: string, site: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(invite));
  const tag = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
  return ["Banns: link this vault to my assistant", "Site: " + site, "Vault: " + vault, "Invite: " + tag, "Issued: " + issued].join("\n");
}
export function loginMessage(vault: string, issued: string, site: string) {
  return ["Banns: sign in to my assistant", "Site: " + site, "Vault: " + vault, "Issued: " + issued].join("\n");
}
/** Ends the session on the server too (the token stops working there), then forgets it here. */
export async function logout() {
  const pending = call("me/logout", {});
  setSession(null);
  await pending.catch(() => undefined);
}

export function useMe() {
  const token = useSession();
  const [me, setMe] = useState<Me | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!token) return setMe(null);
    let live = true;
    call<Me>("me")
      .then((m) => live && setMe(m))
      .catch(() => live && setMe(null));
    return () => {
      live = false;
    };
  }, [token, tick]);
  return { me, reload: () => setTick((n) => n + 1) };
}
