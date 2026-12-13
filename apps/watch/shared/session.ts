import {
  acknowledge,
  applySuggestion,
  distance,
  initial,
  latest,
  log,
  nextKst,
  observe,
  review,
  simulated,
  start,
  stop,
  type Language,
  type Mode,
  type State,
  type Effect,
  type Observation,
  type Snapshot,
  type Rating,
  type Arm,
} from "./engine";

export type Credentials = { phone?: string; vapid?: string; push?: boolean; ai?: boolean; checked?: Observation };
export type Session = {
  state: State;
  sample?: Observation;
  origin: "nano" | "direct";
  consentAt?: number;
  call?: { id: number; stage: "ringing" | "verify" | "talk"; expires: number };
};
export type View = Session & { config?: Credentials };
export type Action =
  | {
      type: "arm";
      threshold: number;
      end: string;
      delay: 15 | 30;
      lang: Language;
      arm: Arm;
      consent: boolean;
      origin?: string;
    }
  | { type: "stop" | "advance" | "suggestion" | "erase" | "example" }
  | {
      type: "simulate";
      mark: number;
      liq: number;
      side: Snapshot["side"];
      status: "ok" | "unavailable" | "closed" | "unsupported";
    }
  | { type: "ack" | "pickup" | "hangup"; id: number }
  | { type: "verify"; id: number; code: string }
  | { type: "rate"; id: number; rating: Rating }
  | { type: "score"; id: number; inside: boolean; change: "mark" | "liq" | "both" | "none" };
export const sample = (now: number): Snapshot => ({ mark: 100000, liq: 94000, side: "LONG", at: now });
export function create(mode: Mode, now: number, lang: Language = "ko"): Session {
  return { state: initial(mode, now, lang), sample: simulated(mode) ? sample(now) : undefined, origin: "direct" };
}
export function readSample(b: Session, now: number): Observation {
  if (!simulated(b.state.mode) || !b.sample) throw Error("mode");
  return typeof b.sample === "string" ? b.sample : { ...b.sample, at: now };
}
export function finishCall(b: Session, now: number, result?: "failed" | "canceled" | "missed") {
  const call = b.call;
  if (!call) return;
  const r = b.state.records.find((x) => x.id === call.id);
  if (r) {
    r.finished = now;
    r.delivery = result ?? (r.verified ? "ended" : "missed");
    log(b.state, r.delivery === "ended" ? "end" : r.delivery, now, r.id);
  }
  b.call = undefined;
}
export function accept(b: Session, now: number, id: number) {
  if (
    b.call?.id !== id ||
    b.call.stage !== "verify" ||
    now >= b.call.expires ||
    now >= b.state.rule.until ||
    !b.state.active
  )
    throw Error("call");
  const r = b.state.records.find((r) => r.id === id);
  if (!r) throw Error("call");
  b.call.stage = "talk";
  r.delivery = "verified";
  r.verified = now;
  log(b.state, "verified", now, id);
}
export function dispatchDemo(b: Session, intents: Effect[], now: number) {
  if (b.state.mode !== "demo") throw Error("mode");
  if (intents.includes("disconnect")) finishCall(b, now, "canceled");
  if (intents.includes("dial")) {
    const r = latest(b.state)!;
    if (b.call) finishCall(b, now);
    r.delivery = "ringing";
    b.call = { id: r.id, stage: "ringing", expires: now + 90000 };
  }
  if (b.call && now >= b.call.expires) finishCall(b, now);
}
export function stepDemo(b: Session, now: number) {
  if (!b.state.active) return;
  if (b.state.mode !== "demo") throw Error("mode");
  const effects = observe(b.state, readSample(b, now), now);
  if (effects.includes("recheck")) effects.push(...observe(b.state, readSample(b, now), now, true));
  dispatchDemo(b, effects, now);
}
/** Common commands. Carrier verification, network confirmations and access checks belong to the server. */
export function change(b: Session, a: Action, now: number) {
  const s = b.state;
  if (!a || typeof a !== "object") throw Error("action");
  switch (a.type) {
    case "arm": {
      if (a.consent !== true) throw Error("consent");
      if (s.mode === "live" && a.arm !== "dialog") throw Error("mode");
      const until = nextKst(now, a.end);
      start(s, { threshold: a.threshold, delay: a.delay, lang: a.lang, arm: a.arm, until }, now);
      b.consentAt = now;
      b.origin = a.origin === "nano" ? "nano" : "direct";
      break;
    }
    case "stop":
      finishCall(b, now, "canceled");
      stop(s, now);
      b.consentAt = undefined;
      break;
    case "simulate":
      if (!simulated(s.mode)) throw Error("mode");
      if (
        !["LONG", "SHORT"].includes(a.side) ||
        !["ok", "unavailable", "closed", "unsupported"].includes(a.status) ||
        ![a.mark, a.liq].every((n) => Number.isFinite(n) && n > 0 && n <= 10000000)
      )
        throw Error("sample");
      b.sample = a.status === "ok" ? { side: a.side, mark: a.mark, liq: a.liq, at: now } : a.status;
      break;
    case "advance":
      if (s.mode !== "demo" || !s.active) throw Error("mode");
      for (let i = 0; i < 15 && s.active; i++) stepDemo(b, s.now + 1000);
      return;
    case "pickup": {
      if (s.mode !== "demo" || !b.call || b.call.id !== a.id || b.call.stage !== "ringing") throw Error("call");
      b.call.stage = "verify";
      const r = s.records.find((r) => r.id === a.id)!;
      r.delivery = "connected";
      log(s, "linked", now, r.id);
      break;
    }
    case "verify":
      if (s.mode !== "demo") throw Error("mode");
      accept(b, now, a.id);
      break;
    case "hangup":
      if (!b.call || b.call.id !== a.id) throw Error("call");
      finishCall(b, now);
      break;
    case "ack":
      acknowledge(s, a.id, now);
      if (b.call && b.call.stage !== "talk") finishCall(b, now, "canceled");
      break;
    case "rate":
      review(s, a.id, a.rating, now);
      break;
    case "suggestion":
      applySuggestion(s, now);
      break;
    case "score": {
      const r = s.records.find((r) => r.id === a.id);
      if (
        !r?.before ||
        r.score ||
        !s.current ||
        s.health !== "ok" ||
        s.open !== r.id ||
        typeof a.inside !== "boolean" ||
        !["mark", "liq", "both", "none"].includes(a.change) ||
        !simulated(s.mode)
      )
        throw Error("score");
      const m = r.before.mark !== r.trigger.mark,
        l = r.before.liq !== r.trigger.liq;
      const source = m ? (l ? "both" : "mark") : l ? "liq" : "none";
      r.score = {
        at: now,
        correct: a.inside === distance(s.current) <= r.rule.threshold && a.change === source && now - r.began <= 60000,
      };
      break;
    }
    case "example": {
      // An explicit, fully synthetic, isolated demo. Never imported into the live store.
      if (s.mode !== "demo" || s.active || s.records.length) throw Error("mode");
      for (let i = 0; i < 3; i++) {
        const t = now - (3 - i) * 86400000;
        start(s, { ...s.rule, threshold: 3, arm: "dialog", delay: 15, until: t + 3600000 }, t);
        observe(s, sample(t), t);
        const recovered = i === 1 ? 44 : 22;
        for (let j = 1; j <= recovered; j++) {
          const at = t + j * 1000;
          b.sample = { ...sample(at), liq: j === recovered ? 94000 : 98000 };
          stepDemo(b, at);
          if (b.call?.stage === "ringing") {
            b.call.stage = "verify";
            accept(b, at, b.call.id);
            acknowledge(s, b.call.id, at);
          }
        }
        finishCall(b, t + 60000);
        review(s, s.open!, i === 1 ? "useful" : "noise", t + 60000);
        stop(s, t + 70000);
      }
      s.now = now;
      s.rule.until = nextKst(now, "07:00");
      break;
    }
    default:
      throw Error("action");
  }
  if (s.mode === "demo" && s.active) stepDemo(b, now);
}
export function metrics(s: State) {
  return (["push", "fixed", "dialog"] as const).map((arm) => {
    const runs = s.records.filter((r) => r.rule.arm === arm);
    return {
      arm,
      total: runs.length,
      correct: runs.filter((r) => r.score?.correct).length,
      timeout: runs.filter((r) => !r.score && s.now - r.began > 60000).length,
      verified: runs.filter((r) => r.verified).length,
      missed: runs.filter((r) => r.delivery === "missed" || r.delivery === "failed").length,
    };
  });
}
