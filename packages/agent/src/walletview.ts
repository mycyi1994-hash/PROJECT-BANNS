import type { ClosedTrade } from "./habits";
import type { Position } from "./tools";

/**
 * What the app tells Banns about the user's own wallet for one conversation. The keys never leave the
 * device, so the device reads the exchange and sends this. It is the user's word about their own account:
 * checked for shape, used only in that user's conversation, never stored.
 */
export type WalletView = {
  at: number;
  holdings: {
    coin: string;
    side: "long" | "short";
    size: number;
    entry: number;
    mark: number;
    leverage: number;
    pnl: number;
    stop?: number;
  }[];
  trades: (ClosedTrade & { words?: string })[];
  /** The order Banns has just stepped in front of. */
  held?: { coin: string; side: "long" | "short"; why: string; words?: string };
  resting?: boolean;
  /** An order the app has just laid out as a card, from their own words. */
  laid?: { coin: string; side: "long" | "short" };
};

const bad = () => Error("wallet");
const num = (v: unknown, lo = -1e12, hi = 1e13) => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) throw bad();
  return v;
};
const coin = (v: unknown) => {
  if (typeof v !== "string" || !/^[A-Z0-9]{2,10}$/.test(v)) throw bad();
  return v;
};
const side = (v: unknown) => {
  if (v !== "long" && v !== "short") throw bad();
  return v;
};
const words = (v: unknown, most = 160) => {
  if (v === undefined) return undefined;
  if (typeof v !== "string" || v.length > most) throw bad();
  return v.replace(/[<>\s]+/g, " ").trim() || undefined;
};
const list = (v: unknown, most: number) => {
  if (!Array.isArray(v) || v.length > most) throw bad();
  return v as Record<string, unknown>[];
};

/** Throws on anything that is not a wallet. `now` is the server's own clock. */
export function walletView(input: unknown, now: number): WalletView | undefined {
  if (input === undefined || input === null) return undefined;
  if (typeof input !== "object") throw bad();
  const v = input as Record<string, unknown>;
  const held = v.held as Record<string, unknown> | undefined;
  return {
    at: now,
    holdings: list(v.holdings, 8).map((h) => ({
      coin: coin(h.coin),
      side: side(h.side),
      size: num(h.size, 0),
      entry: num(h.entry, 0),
      mark: num(h.mark, 0),
      leverage: num(h.leverage, 1, 200),
      pnl: num(h.pnl),
      ...(h.stop === undefined ? {} : { stop: num(h.stop, 0) }),
    })),
    trades: list(v.trades, 40).map((x) => ({
      symbol: coin(x.symbol),
      side: side(x.side),
      openedAt: num(x.openedAt, 0, now + 60_000),
      closedAt: num(x.closedAt, 0, now + 60_000),
      entry: num(x.entry, 0),
      exit: num(x.exit, 0),
      size: num(x.size, 0),
      pnl: num(x.pnl),
      ...(words(x.words) ? { words: words(x.words) } : {}),
    })),
    ...(held
      ? {
          held: {
            coin: coin(held.coin),
            side: side(held.side),
            why: words(held.why, 200) ?? "",
            words: words(held.words),
          },
        }
      : {}),
    ...(v.resting === true ? { resting: true } : {}),
    ...(v.laid
      ? {
          laid: {
            coin: coin((v.laid as Record<string, unknown>).coin),
            side: side((v.laid as Record<string, unknown>).side),
          },
        }
      : {}),
  };
}

const cents = (n: number) => Math.round(n * 100) / 100;
/** The position they mean when they say "my position": the first one held. */
export function walletPosition(w: WalletView): Position {
  const h = w.holdings[0];
  if (!h) return { status: "closed" };
  return {
    status: "ok",
    symbol: h.coin + "USDT",
    side: h.side === "long" ? "LONG" : "SHORT",
    mark: h.mark,
    entry: h.entry,
    size: h.size,
    leverage: h.leverage,
    unrealizedPnl: cents(h.pnl),
    ...(h.stop === undefined ? {} : { stop: h.stop }),
    at: w.at,
  };
}

/** The same wallet as something Banns knows. No figures of its own: those come from get_positions. */
export function walletLines(w: WalletView): string[] {
  const said = w.trades.filter((x) => x.words).slice(0, 6);
  return [
    "They trade in their Banns wallet, on a test exchange with practice money. Treat the decisions as real; do not keep pointing out that the money is not.",
    ...(w.holdings.length ? [] : ["They hold nothing right now."]),
    ...w.holdings.slice(1).map((h) => `They also hold ${h.coin}, ${h.side}.`),
    ...said.map(
      (x) =>
        `Going into ${x.symbol.replace(/USDT$/, "")} ${x.side}, they wrote "${x.words}". It closed at a ${x.pnl < 0 ? "loss" : "gain"}.`,
    ),
    ...(w.held
      ? [
          `A moment ago they were about to send an order: ${w.held.coin}, ${w.held.side}. You stopped them and said: "${w.held.why}"` +
            (w.held.words ? ` They had written "${w.held.words}" as the reason.` : "") +
            " They chose to talk it over instead of sending it. Find out what is pulling them in, starting with the feeling, not the chart. When the talk ends the app asks them to rest or to go ahead; that choice is theirs.",
        ]
      : []),
    ...(w.resting ? ["They are taking the short break you suggested."] : []),
    ...(w.laid
      ? [
          `From what they just said, the app has put an order on their screen as a card with a chart: ${w.laid.coin}, ${w.laid.side}. Its figures are there, so do not repeat them. Give your view of the decision in a sentence or two. Sending it is theirs to do.`,
        ]
      : []),
  ];
}

/** What Banns opens with when the user wants to talk an order over. Why it stopped them was said a moment ago. */
export const heldOpening = (lang: "ko" | "en") =>
  lang === "ko" ? "네, 얘기해요. 지금 어떤 마음이에요?" : "Okay, let’s talk. What is going on for you right now?";
