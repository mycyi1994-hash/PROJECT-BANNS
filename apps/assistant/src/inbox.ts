import { useMemo, useSyncExternalStore } from "react";
import type { View } from "./app-context";
import type { Text } from "./i18n";
import { DAY_MS, HOUR_MS, MINUTE, liqDistance } from "./model";
import { useStore, type Store } from "./store";

export type NoticeKind = "security" | "money" | "market" | "report";

export type Notice = {
  id: string;
  at: number;
  kind: NoticeKind;
  tone: "up" | "down" | "warn" | "gold" | "plain";
  title: Text;
  /** Where a tap leads: a screen, or a question for the assistant. */
  to?: View;
  ask?: Text;
};

const KEY = "banns.inbox.v1";

type Saved = { base: number; seen: number };

function read(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Saved;
      if (p && typeof p.base === "number" && typeof p.seen === "number") return p;
    }
  } catch {
    /* fall through */
  }
  // Seeded notices hang off the first visit, so they age like real ones instead of following the clock.
  const now = Date.now();
  const fresh = { base: now, seen: now - 6 * HOUR_MS };
  try {
    localStorage.setItem(KEY, JSON.stringify(fresh));
  } catch {
    /* keep in memory */
  }
  return fresh;
}

let saved = read();
const subs = new Set<() => void>();
const get = () => saved;

export function markInboxSeen() {
  saved = { ...saved, seen: Date.now() };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* keep in memory */
  }
  subs.forEach((f) => f());
}

export function resetInbox() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
  saved = read();
  subs.forEach((f) => f());
}

function build(s: Store, base: number): Notice[] {
  const pos = s.positions[0];
  const dist = pos ? liqDistance(pos, s.price(pos.symbol)) : 0;
  const seeds: Notice[] = [
    ...(pos
      ? [
          {
            id: "n-liq",
            at: base - 40 * MINUTE,
            kind: "market" as const,
            tone: "warn" as const,
            title: [`${pos.symbol} 청산가까지 ${dist.toFixed(1)}%`, `${pos.symbol}: ${dist.toFixed(1)}% to liquidation`] as const,
            ask: [`${pos.symbol} 롱 청산 위험 알려줘`, `How close is my ${pos.symbol} long to liquidation?`] as const,
          },
        ]
      : []),
    {
      id: "n-cpi",
      at: base - 2 * HOUR_MS,
      kind: "market",
      tone: "gold",
      title: ["22:30 미국 물가 발표", "US inflation at 10:30 PM"],
      ask: ["오늘 밤 중요한 경제 일정 알려줘", "What matters on the calendar tonight?"],
    },
    {
      id: "n-brief",
      at: base - 5 * HOUR_MS,
      kind: "report",
      tone: "plain",
      title: ["아침 브리핑", "Morning briefing"],
      to: "today",
    },
    {
      id: "n-funding",
      at: base - 7 * HOUR_MS,
      kind: "money",
      tone: "plain",
      title: ["펀딩비 -1.49 USDC", "Funding -1.49 USDC"],
      to: "portfolio",
    },
    {
      id: "n-weekly",
      at: base - 3 * DAY_MS,
      kind: "report",
      tone: "gold",
      title: ["주간 리포트", "Weekly report"],
      to: "report",
    },
  ];
  const fromLog: Notice[] = s.activity
    .filter((a) => a.kind !== "connect")
    .map((a) => ({
      id: `n-${a.id}`,
      at: a.at,
      kind: a.kind === "approved" ? ("money" as const) : ("security" as const),
      tone: a.kind === "blocked" ? ("down" as const) : a.kind === "approved" ? ("up" as const) : a.kind === "freeze" ? ("warn" as const) : ("gold" as const),
      title: a.kind === "blocked" ? ([`차단: ${typeof a.title === "string" ? a.title : a.title[0]}`, `Refused: ${typeof a.title === "string" ? a.title : a.title[1]}`] as const) : a.title,
      to: "activity" as const,
    }));
  return [...seeds, ...fromLog].sort((a, b) => b.at - a.at);
}

export function useInbox() {
  const s = useStore();
  const state = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    get,
    get,
  );
  // Rebuild when the log or the open position changes, not on every price tick.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const notices = useMemo(() => build(s, state.base), [s.activity, s.positions.length, state.base]);
  const unread = notices.filter((n) => n.at > state.seen).length;
  return { notices, unread, seen: state.seen };
}
