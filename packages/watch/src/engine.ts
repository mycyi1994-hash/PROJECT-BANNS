/** Single-position state machine. All times are epoch ms, percentages are in points.
 * No external I/O. A single owner mutates the process-local state,
 * then durably commits before executing any returned notification intents. */
export type Language = "ko" | "en";
export type Mode = "demo" | "shadow" | "rehearsal" | "live";
export type Arm = "push" | "fixed" | "dialog";
export type Policy = {
  threshold: number;
  delay: 15 | 30;
  until: number;
  continuous?: boolean;
  lang: Language;
  arm: Arm;
};
export type Snapshot = {
  side: "LONG" | "SHORT";
  mark: number;
  liq: number;
  at: number;
  /** Optional position details for spoken answers. The risk engine never reads them. */
  size?: number;
  entry?: number;
  leverage?: number;
};
export type Observation = Snapshot | "closed" | "unavailable" | "unsupported";
export type Rating = "useful" | "noise" | "late";
export type Delivery =
  | "pending"
  | "ringing"
  | "connected"
  | "verified"
  | "ended"
  | "missed"
  | "failed"
  | "screen"
  | "canceled"
  | "limited"
  | "shadow";
export type Incident = {
  example?: boolean;
  origin?: "nano" | "direct";
  id: number;
  rule: Policy;
  revision: number;
  before?: Snapshot;
  trigger: Snapshot;
  began: number;
  closed?: number;
  acknowledged?: number;
  /** The reading the owner saw when they acknowledged: the baseline for "better or worse than before?" */
  checkpoint?: Snapshot;
  firstCheckpoint?: Snapshot;
  secondCheckpoint?: Snapshot;
  urgent?: number;
  called?: number;
  /** Attempts recorded at dispatch. called/recalled mark rule decisions, even when suppressed. */
  attempts?: { at: number; pct: number }[];
  backInside?: boolean;
  /** Distance (points) the owner was last told about: at the call, then at their acknowledgment. */
  told?: number;
  /** A second call, made once, when the position newly entered 1% after the owner was called or acknowledged. */
  recalled?: number;
  /** The acknowledgment that answered the second call. */
  reacknowledged?: number;
  delivery?: Delivery;
  pushConfigured?: boolean;
  /** Only aggregated labels and counts. No voice transcripts or verification digits. */
  questions?: { total: number; ambiguous: number; resolved: number };
  screenAt?: number;
  wrongCodes?: number;
  connected?: number;
  verified?: number;
  finished?: number;
  recovered?: number;
  interrupted?: boolean;
  rating?: Rating;
  score?: { at: number; correct: boolean };
};
export type EventKind =
  | "armed"
  | "stopped"
  | "expired"
  | "degraded"
  | "restored"
  | "unsupported"
  | "closed"
  | "rearm"
  | "push"
  | "urgent"
  | "screen"
  | "canceled"
  | "ack"
  | "dial"
  | "linked"
  | "verified"
  | "end"
  | "missed"
  | "failed"
  | "pushFailed"
  | "texted"
  | "textFailed"
  | "limited"
  | "rated"
  | "applied"
  | "shadow"
  | "gap";
export type Log = { seq: number; at: number; kind: EventKind; incident?: number; distance?: number };
export type State = {
  mode: Mode;
  origin?: "nano" | "direct";
  rule: Policy;
  active: boolean;
  revision: number;
  seq: number;
  health: "idle" | "ok" | "degraded" | "closed" | "unsupported";
  now: number;
  current?: Snapshot;
  baseline?: Snapshot;
  pending?: number;
  clearSince?: number;
  open?: number;
  records: Incident[];
  logs: Log[];
  nights: string[];
};
export type Effect = "notify" | "recheck" | "dial" | "disconnect";
export const FRESH = 5000;
export const expired = (s: State, now: number) => s.rule.continuous !== true && now >= s.rule.until;
export function prune(s: State, now: number) {
  const cutoff = now - 30 * 86400000;
  s.records = s.records.filter((r) => r.began >= cutoff || r.id === s.open);
  s.logs = s.logs.filter((l) => l.at >= cutoff);
  s.nights = s.nights.filter((t) => Date.parse(t) + 27 * 3600000 >= cutoff);
}
export const simulated = (mode: Mode) => mode === "demo" || mode === "rehearsal";
export const pstn = (mode: Mode) => mode === "live" || mode === "rehearsal";
export const distance = (s: Snapshot) => ((s.side === "LONG" ? 1 : -1) * (s.mark - s.liq) * 100) / s.mark;
/** A comparison of two observations, never a claim about the cause of an exchange update. */
export function changeSource(r: Incident) {
  const a = r.before, b = r.trigger;
  if (!a || a.side !== b.side || b.at < a.at || b.at - a.at > FRESH) return "unknown";
  if (a.mark !== b.mark) return a.liq === b.liq ? "mark" : "both";
  return a.liq === b.liq ? "none" : "liq";
}

export function changeCounts(records: Incident[]) {
  const counts = { mark: 0, liq: 0, both: 0, none: 0, unknown: 0 };
  for (const r of records) if (!r.example) counts[changeSource(r)]++;
  return counts;
}

export function distanceText(s: Snapshot) {
  const d = distance(s);
  return d > 0 && d < 0.01 ? "<0.01%" : d <= 0 ? "≤0%" : d.toFixed(2) + "%";
}
export function nextKst(now: number, hhmm: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) throw Error("time");
  const k = new Date(now + 9 * 3600000);
  const [h, m] = hhmm.split(":").map(Number);
  const end = k.setUTCHours(h, m, 0, 0) - 9 * 3600000;
  return end > now ? end : end + 86400000;
}
export function initial(mode: Mode, now: number, lang: Language = "ko"): State {
  return {
    mode,
    now,
    active: false,
    revision: 0,
    seq: 0,
    health: "idle",
    records: [],
    logs: [],
    nights: [],
    rule: { threshold: 3, delay: 15, arm: "dialog", until: nextKst(now, "07:00"), lang },
  };
}
export const latest = (s: State) => s.records.find((r) => r.id === s.open);
export function log(s: State, kind: EventKind, at: number, id = s.open) {
  s.logs.unshift({ seq: ++s.seq, kind, at, incident: id, distance: s.current && distance(s.current) });
  s.logs.length = Math.min(s.logs.length, 400);
}
export function validate(p: Policy, now: number) {
  if (
    !Number.isFinite(p.threshold) ||
    p.threshold < 1 ||
    p.threshold > 3 ||
    ![15, 30].includes(p.delay) ||
    !["push", "fixed", "dialog"].includes(p.arm) ||
    !["ko", "en"].includes(p.lang) ||
    (p.continuous !== undefined && typeof p.continuous !== "boolean") ||
    !Number.isSafeInteger(p.until) ||
    p.until <= now ||
    p.until > now + 86400000
  )
    throw Error("policy");
}
export function start(s: State, rule: Policy, now: number) {
  validate(rule, now);
  if (s.active) throw Error("active");
  s.rule = { ...rule };
  s.active = true;
  s.revision++;
  s.now = now;
  s.health = "idle";
  // A watch day starts at noon KST. A manual restart at 1 am is still the same night.
  const night = new Date(now - 3 * 3600000).toISOString().slice(0, 10);
  s.nights = [...new Set([night, ...s.nights])].slice(0, 30);
  log(s, "armed", now);
}
function closeIncident(s: State, now: number) {
  const r = latest(s);
  if (r) r.closed = now;
  s.open = s.pending = s.clearSince = undefined;
}
export function stop(s: State, now: number, expired = false): Effect[] {
  if (!s.active) return [];
  log(s, expired ? "expired" : "stopped", now);
  closeIncident(s, now);
  s.active = false;
  s.now = now;
  s.health = "idle";
  s.current = s.baseline = undefined;
  return ["disconnect"];
}
/** Records the owner's acknowledgment and the reading they saw. Returns false when nothing new was recorded. */
export function acknowledge(s: State, id: number, now: number) {
  const r = latest(s);
  if (!r || r.id !== id) throw Error("incident");
  const first = r.acknowledged === undefined;
  if (!first && (r.recalled === undefined || r.reacknowledged !== undefined)) return false;
  if (first) r.acknowledged = now;
  else r.reacknowledged = now;
  if (s.current && valid(s.current, now)) {
    r.checkpoint = { ...s.current };
    if (first) r.firstCheckpoint = r.checkpoint;
    else r.secondCheckpoint = r.checkpoint;
    r.told = distance(s.current);
  }
  log(s, "ack", now);
  return true;
}
export function valid(o: Observation, now: number): o is Snapshot {
  return (
    typeof o === "object" &&
    o !== null &&
    ["LONG", "SHORT"].includes(o.side) &&
    Number.isFinite(o.mark) &&
    o.mark > 0 &&
    Number.isFinite(o.liq) &&
    o.liq > 0 &&
    Number.isSafeInteger(o.at) &&
    o.at <= now &&
    now - o.at <= FRESH
  );
}
export function observe(s: State, input: Observation, now: number, rechecked = false): Effect[] {
  if (!s.active || now < s.now) return [];
  if (expired(s, now)) return stop(s, now, true);
  const effects = new Set<Effect>();
  const gap = now - s.now > FRESH;
  s.now = now;
  if (gap) {
    s.pending = s.clearSince = undefined;
    const r = latest(s);
    if (r) r.interrupted = true;
    log(s, "gap", now);
  }
  if (!valid(input, now)) {
    const health = input === "closed" ? "closed" : input === "unsupported" ? "unsupported" : "degraded";
    s.current = undefined;
    s.pending = s.clearSince = undefined;
    if (s.health !== health) {
      log(s, health, now);
      effects.add("notify");
    }
    s.health = health;
    if (health === "closed") {
      if (s.open) effects.add("disconnect");
      closeIncident(s, now);
      s.baseline = undefined;
    } else {
      const r = latest(s);
      if (r) r.interrupted = true;
    }
    return [...effects];
  }
  if (s.current && input.at < s.current.at) return [];
  if (s.health === "degraded" || s.health === "unsupported") log(s, "restored", now);
  const previousSide = latest(s)?.trigger.side ?? s.baseline?.side;
  if (previousSide && previousSide !== input.side) {
    closeIncident(s, now);
    s.baseline = undefined;
    effects.add("disconnect");
  }
  s.health = "ok";
  s.current = { ...input };
  const d = distance(input);
  let r = latest(s);
  if (d > s.rule.threshold) {
    if (s.pending !== undefined && r && !r.called && !r.acknowledged) log(s, "canceled", now);
    s.pending = undefined;
    if (r) {
      r.recovered ??= now;
      r.backInside = false;
    }
    if (d >= 4) {
      s.clearSince ??= now;
      if (r && now - s.clearSince >= 60000) {
        log(s, "rearm", now);
        effects.add("disconnect");
        closeIncident(s, now);
      }
    } else s.clearSince = undefined;
    if (!s.open) s.baseline = { ...input };
    return [...effects];
  }
  s.clearSince = undefined;
  if (!r) {
    r = {
      id: s.seq + 1,
      origin: s.origin,
      began: now,
      before: s.baseline,
      trigger: { ...input },
      revision: s.revision,
      rule: { ...s.rule },
    };
    r.attempts = [];
    s.open = r.id;
    s.records.unshift(r);
    s.records.length = Math.min(200, s.records.length);
    log(s, "push", now);
    effects.add("notify");
  } else if (r.recovered) {
    r.backInside = true;
    // Multiple excursions make this incident unsuitable for the simple delay comparison.
    r.interrupted = true;
    if (s.pending === undefined && !r.acknowledged && !r.called) {
      log(s, "push", now);
      effects.add("notify");
    }
  }
  s.pending ??= now;
  if (d <= 1 && r.urgent === undefined) {
    r.urgent = now;
    log(s, "urgent", now);
    effects.add("notify");
  }
  if (s.rule.arm === "push") return [...effects];
  // The owner has heard about this incident once their call ended or they acknowledged it.
  const again = (r.called !== undefined && r.finished !== undefined) || r.acknowledged !== undefined;
  if (r.called !== undefined && !again) return [...effects];
  if (again) {
    // Call once more only when the position newly entered 1% after what the owner last heard.
    const told = r.told ?? distance(r.checkpoint ?? r.trigger);
    if (r.recalled !== undefined || d > 1 || told <= 1) return [...effects];
  } else if (d > 1 && now - s.pending < s.rule.delay * 1000) return [...effects];
  if (!rechecked) effects.add("recheck");
  else {
    if (again) r.recalled = now;
    else r.called = now;
    r.told = d;
    if (s.mode === "shadow") {
      r.delivery = "shadow";
      log(s, "shadow", now);
    } else {
      r.delivery = "pending";
      log(s, "dial", now);
      effects.add("dial");
    }
  }
  return [...effects];
}
export function review(s: State, id: number, rating: Rating, at: number) {
  const r = s.records.find((r) => r.id === id);
  if (!r || !["useful", "noise", "late"].includes(rating)) throw Error("review");
  r.rating = rating;
  log(s, "rated", at, id);
}
/** A conservative paired historical replay. Only observed, uninterrupted,
 * non-urgent, user-labelled calls count. Never extrapolate a censored episode. */
export function learn(s: State) {
  const eligible = s.records.filter(
    (r) =>
      r.rule.threshold === s.rule.threshold &&
      r.rule.delay === 15 &&
      r.rating &&
      r.called !== undefined &&
      !r.interrupted &&
      !r.urgent &&
      r.recovered !== undefined &&
      r.recovered > r.called &&
      r.verified &&
      r.delivery !== "failed" &&
      r.called - r.began < 30000,
  );
  const early = eligible.filter((r) => r.recovered! - r.began < 30000);
  const avoided = early.filter((r) => r.rating === "noise").length;
  const harmful = early.length - avoided;
  const late = eligible.some((r) => r.rating === "late");
  return {
    compared: eligible.length,
    avoided,
    harmful,
    delayed: eligible.length - early.length,
    suggest: s.rule.delay === 15 && eligible.length >= 3 && avoided >= 2 && !harmful && !late,
  };
}
export function applySuggestion(s: State, now: number) {
  if (s.active || !learn(s).suggest) throw Error("proposal");
  s.rule = { ...s.rule, delay: 30 };
  s.revision++;
  log(s, "applied", now);
}
export function summarize(s: State) {
  const minutes = Array.from({ length: 24 }, () => 0);
  let total = 0,
    acknowledged = 0,
    seconds = 0,
    useful = 0,
    noise = 0,
    late = 0;
  for (const r of s.records) {
    minutes[new Date(r.began + 9 * 3600000).getUTCHours()]++;
    total += attempts(r).length;
    if (r.acknowledged !== undefined) {
      acknowledged++;
      seconds += (r.acknowledged - r.began) / 1000;
    }
    if (r.rating === "useful") useful++;
    if (r.rating === "noise") noise++;
    if (r.rating === "late") late++;
  }
  return {
    hours: minutes,
    total,
    acknowledged,
    seconds: acknowledged ? Math.round(seconds / acknowledged) : null,
    useful,
    noise,
    late,
    nights: s.nights.length,
    repeatWithinWeek: s.nights.some((d, i) => i > 0 && Date.parse(s.nights[i - 1]) - Date.parse(d) <= 7 * 86400000),
    learn: learn(s),
  };
}

export function recordAttempt(s: State, at: number) {
  const r = latest(s);
  if (!r || !s.current || s.mode === "shadow" || s.rule.arm === "push") throw Error("incident");
  (r.attempts ??= []).push({ at, pct: distance(s.current) });
  r.delivery = "ringing";
}

/** Older snapshots kept only decision times, never infer a dial from a suppressed decision. */
export function attempts(r: Incident): { at: number; pct?: number }[] {
  if (r.attempts) return r.attempts;
  if (!r.delivery || ["limited", "shadow", "pending"].includes(r.delivery)) return [];
  return [r.called, r.recalled].flatMap(at => at === undefined ? [] : [{ at }]);
}
export function callStatus(s: State, callsLeft?: number) {
  const r = latest(s);
  const fresh = s.active && s.health === "ok" && s.current && valid(s.current, s.now);
  const inside = !!fresh && distance(s.current!) <= s.rule.threshold;
  const urgent = inside && distance(s.current!) <= 1;
  const wait = urgent || s.pending === undefined ? 0 : Math.max(0, s.pending + s.rule.delay * 1000 - s.now);
  const reason = s.mode === "shadow" ? "shadow" : s.rule.arm === "push" ? "push" :
    callsLeft === 0 ? "quota" : pstn(s.mode) && !s.rule.continuous && s.rule.until - s.now - wait < 10000 ? "ending" : undefined;
  const due = !!(inside && !reason && r && s.pending !== undefined && r.called === undefined && r.acknowledged === undefined);
  const again = !reason && r?.recalled === undefined && (r?.told ?? (r && distance(r.trigger)) ?? 0) > 1;
  return { inside, urgent, due, again, reason, remain: Math.ceil(wait / 1000) };
}
