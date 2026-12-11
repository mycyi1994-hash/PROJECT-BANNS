/**
 * Agent-to-agent protocol with selective disclosure.
 *
 * When your agent coordinates with a friend's agent it sends signed envelopes, and each
 * agent answers only with what its owner's disclosure policy allows. For scheduling
 * that is free/busy windows, never event titles, locations or attendees. A request to
 * move money becomes a bann on the friend's side, so their agent cannot be talked into
 * paying either.
 */
import { type HybridSignature, type KeyBundle, type PublicIdentity, hybridSign, hybridVerify } from "./crypto.js";
import type { CalendarEvent } from "./world.js";
import { type Json, canonicalJson, fromUnits, randomHex, utf8ToBytes } from "./util.js";
import { type Lang, msg } from "./i18n.js";

export type A2AType = "availability.query" | "availability.reply" | "split.request" | "split.reply";

export interface Envelope {
  v: 1;
  id: string;
  type: A2AType;
  from: string;
  to: string;
  at: number;
  body: Record<string, Json>;
  sig: HybridSignature;
}

function envelopeBytes(e: Omit<Envelope, "sig">): Uint8Array {
  return utf8ToBytes(`banns/a2a/v1|${canonicalJson(e)}`);
}

export function seal(from: KeyBundle, to: string, type: A2AType, body: Record<string, Json>, at = Date.now()): Envelope {
  const unsigned = { v: 1 as const, id: randomHex(12), type, from: from.identity.id, to, at, body };
  return { ...unsigned, sig: hybridSign(from, envelopeBytes(unsigned)) };
}

export function verifyEnvelope(env: Envelope, sender: PublicIdentity): boolean {
  if (env.from !== sender.id) return false;
  const { sig, ...unsigned } = env;
  return hybridVerify(sender, envelopeBytes(unsigned), sig).ok;
}

export interface DisclosurePolicy {
  /** Fields this agent may share with friends' agents. */
  shareWithFriends: string[];
  /** Fields that are never shared with anyone, whatever an agent asks. */
  neverShare: string[];
}

export const DEFAULT_DISCLOSURE: DisclosurePolicy = {
  shareWithFriends: ["free_busy", "first_name", "dietary_preferences"],
  neverShare: ["event_titles", "locations", "health", "finances", "exact_location", "contacts", "credentials"],
};

export function filterFields(requested: string[], policy: DisclosurePolicy, isFriend: boolean): { allowed: string[]; refused: string[] } {
  const allowed: string[] = [];
  const refused: string[] = [];
  for (const f of requested) {
    if (!policy.neverShare.includes(f) && isFriend && policy.shareWithFriends.includes(f)) allowed.push(f);
    else refused.push(f);
  }
  return { allowed, refused };
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Free windows inside [from, to] on a given day, computed from private events. */
export function freeWindows(events: CalendarEvent[], day: CalendarEvent["day"], from: string, to: string): { start: string; end: string }[] {
  const busy = events
    .filter((e) => e.day === day)
    .map((e) => [toMin(e.start), toMin(e.end)] as const)
    .sort((a, b) => a[0] - b[0]);
  const out: { start: string; end: string }[] = [];
  let cursor = toMin(from);
  const end = toMin(to);
  for (const [s, e] of busy) {
    if (e <= cursor || s >= end) continue;
    if (s > cursor) out.push({ start: toHHMM(cursor), end: toHHMM(Math.min(s, end)) });
    cursor = Math.max(cursor, e);
  }
  if (cursor < end) out.push({ start: toHHMM(cursor), end: toHHMM(end) });
  return out;
}

export function intersectWindows(
  a: { start: string; end: string }[],
  b: { start: string; end: string }[],
): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  for (const x of a)
    for (const y of b) {
      const s = Math.max(toMin(x.start), toMin(y.start));
      const e = Math.min(toMin(x.end), toMin(y.end));
      if (e > s) out.push({ start: toHHMM(s), end: toHHMM(e) });
    }
  return out.sort((p, q) => toMin(p.start) - toMin(q.start));
}

export interface FriendPolicy {
  disclosure: DisclosurePolicy;
  /** Splits up to this amount (base units) are paid from the friend's autonomous lane. */
  autoSplitLimit: bigint;
  /** Simulated time for the friend to approve a bann on their phone. */
  approvalDelayMs: number;
}

export interface SplitResult {
  paid: boolean;
  amount: bigint;
  how: "autonomous" | "approved-by-owner" | "declined";
  note: string;
}

/** A friend's agent, simulated locally. In production this is someone else's Banns. */
export class FriendAgent {
  readonly received: Envelope[] = [];
  readonly sent: Envelope[] = [];

  constructor(
    readonly name: string,
    readonly keys: KeyBundle,
    private readonly calendar: CalendarEvent[],
    readonly policy: FriendPolicy,
    private readonly knownAgents: Map<string, PublicIdentity>,
  ) {}

  get identity(): PublicIdentity {
    return this.keys.identity;
  }

  /** The private events this agent will never disclose (shown in the demo for contrast). */
  privateCalendar(): CalendarEvent[] {
    return this.calendar.slice();
  }

  async handle(env: Envelope, lang: Lang = "en", onPaid?: (amount: bigint, from: string) => void): Promise<Envelope> {
    this.received.push(env);
    const sender = this.knownAgents.get(env.from);
    if (!sender || !verifyEnvelope(env, sender)) {
      return this.reply(env.from, "availability.reply", { error: "unknown or unverified sender" });
    }
    if (env.type === "availability.query") {
      const requested = (env.body.fields as string[]) ?? ["free_busy"];
      const { allowed, refused } = filterFields(requested, this.policy.disclosure, true);
      const body: Record<string, Json> = { owner: this.name, refused };
      if (allowed.includes("free_busy")) {
        const day = env.body.day as CalendarEvent["day"];
        body.free = freeWindows(this.calendar, day, env.body.from as string, env.body.to as string);
      }
      return this.reply(env.from, "availability.reply", body);
    }
    if (env.type === "split.request") {
      const amount = BigInt(env.body.amount as string);
      let result: SplitResult;
      if (amount <= this.policy.autoSplitLimit) {
        result = { paid: true, amount, how: "autonomous", note: msg(lang, "friendAuto", { name: this.name, limit: fromUnits(this.policy.autoSplitLimit) }) };
      } else {
        await new Promise((r) => setTimeout(r, this.policy.approvalDelayMs));
        result = { paid: true, amount, how: "approved-by-owner", note: msg(lang, "friendApproved", { name: this.name }) };
      }
      if (result.paid) onPaid?.(amount, this.name);
      return this.reply(env.from, "split.reply", { paid: result.paid, amount: amount.toString(), how: result.how, note: result.note });
    }
    return this.reply(env.from, "availability.reply", { error: "unsupported" });
  }

  private reply(to: string, type: A2AType, body: Record<string, Json>): Envelope {
    const env = seal(this.keys, to, type, body);
    this.sent.push(env);
    return env;
  }
}
