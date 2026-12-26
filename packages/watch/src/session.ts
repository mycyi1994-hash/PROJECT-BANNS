import {
  acknowledge,
  applySuggestion,
  changeSource,
  distance,
  expired,
  initial,
  latest,
  log,
  nextKst,
  observe,
  recordAttempt,
  review,
  simulated,
  summarize,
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

export type Credentials = {
  phone?: string;
  /** Last four digits of the number Banns calls and texts from, so the owner can tell a real call from a fake. */
  from?: string;
  callsLeft?: number;
  vapid?: string;
  push?: boolean;
  ai?: boolean;
  checked?: Observation;
};
export type Session = {
  state: State;
  sample?: Observation;
  /** The demo's mark price. The app moves it to the live BTC price so the demo matches the market it shows. */
  base?: number;
  consentAt?: number;
  call?: { id: number; stage: "ringing" | "verify" | "talk"; expires: number };
};
export type View = Session & { serverNow?: number; config?: Credentials };
export type Action =
  | {
      type: "arm";
      threshold: number;
      end: string;
      continuous?: boolean;
      delay: 15 | 30;
      lang: Language;
      arm: Arm;
      consent: boolean;
      /** Outside drills: the owner keeps their own alarm and exchange alerts on, because Banns can miss. */
      backup?: boolean;
      origin?: string;
    }
  | { type: "walkthrough"; lang: Language; origin?: string; scenario?: "mark" | "liq" }
  | { type: "stop" | "advance" | "suggestion" | "erase" | "example" }
  | {
      type: "simulate";
      mark: number;
      liq: number;
      side: Snapshot["side"];
      status: "ok" | "unavailable" | "closed" | "unsupported";
      size?: number;
      entry?: number;
      leverage?: number;
    }
  | { type: "ack" | "pickup" | "hangup" | "screen"; id: number }
  | { type: "verify"; id: number; code: string }
  | { type: "rate"; id: number; rating: Rating }
  | { type: "score"; id: number; inside: boolean; change: "mark" | "liq" | "both" | "none" };
/**
 * The demo's one sample position, shared with the app's chat demo (apps/assistant/src/model.ts):
 * a 0.2 BTC isolated long at 15x, 6% from liquidation at the demo mark price.
 */
export const DEMO_MARK = 87400;
/** The liquidation price that puts the demo mark `pct` percent away from it. */
export const demoLiq = (pct: number, base = DEMO_MARK) => Math.round(base * (1 - pct / 100));
/** The sample position at a demo mark of `base`: price levels move with it, the size moves the other way. */
export const sample = (now: number, base = DEMO_MARK): Snapshot => ({
  mark: base,
  liq: demoLiq(6, base),
  side: "LONG",
  at: now,
  size: Math.round((0.2 * DEMO_MARK * 10000) / base) / 10000,
  entry: Math.round((88000 * base) / DEMO_MARK),
  leverage: 15,
});
export function create(mode: Mode, now: number, lang: Language = "ko", base?: number): Session {
  return { state: initial(mode, now, lang), base, sample: simulated(mode) ? sample(now, base) : undefined };
}
/** Move an idle demo to a new mark price. A running watch or call keeps the price it started with. */
export function rebase(b: Session, base: number) {
  if (!(base > 0) || b.base === base || b.state.active || b.call) return false;
  b.base = base;
  if (simulated(b.state.mode)) b.sample = sample(b.state.now, base);
  return true;
}
export function readSample(b: Session, now: number): Observation {
  if (!simulated(b.state.mode) || !b.sample) throw Error("mode");
  return typeof b.sample === "string" ? b.sample : { ...b.sample, at: now };
}
export function finishCall(b: Session, now: number, result?: "failed" | "canceled" | "missed" | "screen") {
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
    expired(b.state, now) ||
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
    recordAttempt(b.state, now);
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
      if (!simulated(s.mode) && a.backup !== true) throw Error("consent");
      if (s.mode === "live" && a.arm !== "dialog") throw Error("mode");
      if (s.mode === "rehearsal" && a.continuous) throw Error("mode");
      const until = nextKst(now, a.end);
      start(
        s,
        { threshold: a.threshold, delay: a.delay, lang: a.lang, arm: a.arm, until, continuous: a.continuous },
        now,
      );
      // A previous drill can finish inside the urgent zone. Never dial on that leftover reading.
      if (simulated(s.mode)) b.sample = sample(now, b.base);
      b.consentAt = now;
      s.origin = a.origin === "nano" ? "nano" : "direct";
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
      if (
        (a.size !== undefined && !(Number.isFinite(a.size) && a.size > 0 && a.size <= 100000)) ||
        (a.entry !== undefined && !(Number.isFinite(a.entry) && a.entry > 0 && a.entry <= 10000000)) ||
        (a.leverage !== undefined && !(Number.isInteger(a.leverage) && a.leverage >= 1 && a.leverage <= 125))
      )
        throw Error("sample");
      b.sample =
        a.status === "ok"
          ? {
              side: a.side,
              mark: a.mark,
              liq: a.liq,
              at: now,
              ...(a.size !== undefined && { size: a.size }),
              ...(a.entry !== undefined && { entry: a.entry }),
              ...(a.leverage !== undefined && { leverage: a.leverage }),
            }
          : a.status;
      break;
    case "walkthrough": {
      if (s.mode !== "demo" || s.active) throw Error("mode");
      s.origin = a.origin === "nano" ? "nano" : "direct";
      start(s, { threshold: 3, arm: "dialog", delay: 15, lang: a.lang, until: now + 300000 }, now);
      b.sample = sample(now, b.base);
      stepDemo(b, now);
      b.sample = a.scenario === "mark"
        ? { ...b.sample, mark: Math.round(b.sample.liq / 0.98) }
        : { ...b.sample, liq: demoLiq(2, b.base) };
      for (let n = 0; n <= 15; n++) stepDemo(b, now + n * 1000);
      s.records[0].example = true;
      return;
    }
    case "advance":
      if (s.mode !== "demo" || !s.active) throw Error("mode");
      for (let i = 0; i < 15 && s.active; i++) stepDemo(b, s.now + 1000);
      return;
    case "pickup": {
      if (s.mode !== "demo" || !b.call || b.call.id !== a.id || b.call.stage !== "ringing") throw Error("call");
      b.call.stage = "verify";
      const r = s.records.find((r) => r.id === a.id)!;
      r.connected = now;
      r.delivery = "connected";
      log(s, "linked", now, r.id);
      break;
    }
    case "verify":
      if (s.mode !== "demo") throw Error("mode");
      accept(b, now, a.id);
      break;
    case "screen": {
      // End the voice channel first. This never authorizes speech or acknowledges the risk.
      const r = latest(s);
      if (!r || r.id !== a.id || b.call?.id !== a.id || b.call.stage !== "verify" ||
          now >= b.call.expires || !s.active || expired(s, now)) throw Error("call");
      r.screenAt = now;
      finishCall(b, now, "screen");
      break;
    }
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
      const source = changeSource(r);
      r.score = {
        at: now,
        correct:
          (r.rule.arm === "push" || (r.verified !== undefined && r.verified <= now && r.delivery !== "failed" && r.screenAt === undefined)) &&
          a.inside === distance(s.current) <= r.rule.threshold &&
          a.change === source &&
          now >= r.began &&
          now - r.began <= 60000,
      };
      break;
    }
    case "example": {
      // An explicit, fully synthetic, isolated demo. Never imported into the live store.
      if (s.mode !== "demo" || s.active || s.records.length) throw Error("mode");
      for (let i = 0; i < 3; i++) {
        const t = now - (3 - i) * 86400000;
        start(s, { ...s.rule, threshold: 3, arm: "dialog", delay: 15, until: t + 3600000 }, t);
        observe(s, sample(t, b.base), t);
        const recovered = i === 1 ? 44 : 22;
        for (let j = 1; j <= recovered; j++) {
          const at = t + j * 1000;
          b.sample = { ...sample(at, b.base), liq: demoLiq(j === recovered ? 6 : 2, b.base) };
          stepDemo(b, at);
          if (b.call?.stage === "ringing") {
            b.call.stage = "verify";
            accept(b, at, b.call.id);
            acknowledge(s, b.call.id, at);
          }
        }
        s.records[0].example = true;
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
    const runs = s.records.filter((r) => !r.example && r.rule.arm === arm);
    return {
      arm,
      total: runs.length,
      correct: runs.filter((r) => r.score?.correct).length,
      timeout: runs.filter((r) => !r.score && s.now - r.began > 60000).length,
      verified: runs.filter((r) => r.verified !== undefined).length,
      connected: runs.filter((r) => r.connected !== undefined).length,
      switched: runs.filter((r) => r.screenAt !== undefined).length,
      withQuestions: runs.filter((r) => r.questions?.total).length,
      missed: runs.filter((r) => r.delivery === "missed" || r.delivery === "failed").length,
    };
  });
}

/** Only relative timing and outcomes leave the device. Example runs never enter the study. */
export function exportResults(s: State) {
  const observations = s.records
    .filter((r) => !r.example)
    .map((r) => {
      const seconds = (t?: number) => (t === undefined ? null : (t - r.began) / 1000);
      return {
        incident: r.id,
        ruleVersion: r.revision,
        pushConfigured: !!r.pushConfigured,
        limit: r.rule.threshold,
        delay: r.rule.delay,
        origin: r.origin,
        arm: r.rule.arm,
        change: changeSource(r),
        screenOnly: r.screenAt !== undefined,
        wrongCodes: r.wrongCodes ?? 0,
        questions: r.questions?.total ?? 0,
        ambiguous: r.questions?.ambiguous ?? 0,
        resolved: r.questions?.resolved ?? 0,
        verified: r.verified !== undefined,
        delivery: r.delivery,
        interrupted: !!r.interrupted,
        secondsToDecision: seconds(r.called),
        secondsToConnect: seconds(r.connected),
        secondsToVerify: seconds(r.verified),
        secondsToEnd: seconds(r.finished),
        secondsToAck: seconds(r.acknowledged),
        score: r.score?.correct ?? null,
        secondsToScore: seconds(r.score?.at),
        feedback: r.rating,
      };
    });
  return {
    mode: s.mode,
    metrics: metrics(s),
    summary: summarize(s),
    includesDemoExamples: observations.length !== s.records.length,
    observations,
  };
}
