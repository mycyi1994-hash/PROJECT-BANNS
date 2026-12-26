import { randomInt } from "node:crypto";
import {
  type Effect,
  type Language,
  type Observation,
  type Snapshot,
  type State,
  nextKst,
  latest,
  distance,
  expired,
  log,
  observe,
  recordAttempt,
  prune,
  pstn,
  simulated,
  stop,
  valid,
} from "@banns/watch/engine";
import { accept, change, create, finishCall, readSample, stepDemo, type Action, type View } from "@banns/watch/session";
import {
  acknowledges,
  answer,
  answersTalk,
  band,
  closing,
  classify,
  explains,
  opening,
  shift,
  sinceAlert,
  talkNext,
  talkPending,
  talkStart,
  weighs,
  type Band,
  type TalkThrough,
} from "@banns/watch/voice";
import type { Data, Store } from "./store";
import type { Feed } from "./exchange";
import { subscription, type notifier } from "./push";
import { localOnly, type Classify } from "./intent";

export type Dial = { id: number; lang: Language; prompt: string; seconds: number };
export interface Phone {
  suffix: string;
  /** Last four digits of the caller ID. */
  from?: string;
  dial(call: Dial): Promise<void>;
  speak(id: number, text: string): void;
  hangup(id: number): void;
  /** Ends the call once `ms` have passed, so the last words are heard first. */
  close?(id: number, ms: number): void;
}
export type Options = {
  feed?: Feed;
  phone?: Phone;
  push?: ReturnType<typeof notifier>;
  vapid?: string;
  /** In-call question labels. Without it, only the local rules run. */
  classify?: Classify;
  now?: () => number;
  maxCalls?: number;
  /** Call history hook: the multi-user server writes these into the user's `calls` table. */
  onErase?: () => void;
  onCall?: (event: "dialed" | "connected" | "ended", id: number, at: number, result?: string) => void;
  /** Acknowledgment hook: the multi-user server keeps the reading the owner saw in the user's `acks` table. */
  onAck?: (id: number, at: number, seen?: Snapshot) => void;
  /** A text to the owner's registered number when a call was not answered or could not be placed. */
  text?: (body: string) => Promise<unknown>;
};
/** At most one missed-call text in this long, however many calls fail. */
export const TEXT_GAP = 10 * 60000;
/** The text names no amount, no price and no link, so a copy of it cannot be used to phish. */
export function missedText(lang: Language, drill: boolean) {
  return lang === "ko"
    ? "[Banns] " +
        (drill ? "(연습) " : "") +
        "감시 중인 포지션이 기준선 안에 들어왔는데 전화가 연결되지 않았어요. 거래소 앱에서 직접 확인하세요. Banns 문자에는 링크가 없습니다."
    : "[Banns] " +
        (drill ? "(Drill) " : "") +
        "Your watched position crossed your line and the call did not connect. Check your exchange app directly. Banns texts never contain links.";
}
type Kind = "review" | "risk" | "health" | "missed" | "test" | "brief";
export class WatchService {
  private data: Data;
  private pairing?: { id: number; pin: string; attempts: number };
  private reading = false;
  private again = false;
  private clock: () => number;
  private timer?: NodeJS.Timeout;
  private turn = 0;
  /** The call whose last answer is a goodbye: hang up once it has been spoken. */
  private closing?: number;
  /** A trade being talked through on this call: which question comes next, and what the owner said. */
  private talking?: { id: number; talk: TalkThrough; done?: boolean };
  private checked?: Observation;
  private shift = 0;
  private lastProbe = -Infinity;
  private stopped = false;
  /** The risk band last spoken on the current call, so a crossing is announced once. */
  private heard?: { id: number; band: Band; at: number };
  constructor(
    private store: Store,
    private opts: Options,
  ) {
    this.clock = opts.now ?? Date.now;
    this.data = store.read(this.clock());
    if (this.state.mode === "demo") this.shift = Math.max(0, this.state.now - this.clock());
    const s = this.state;
    if (!simulated(s.mode) && !opts.feed) throw Error("Missing account connection");
    if (pstn(s.mode) && !opts.phone) throw Error("Missing voice connection");
    if (this.data.book.call) {
      // Never replay a potentially submitted dial after a process crash.
      const id = this.data.book.call.id;
      finishCall(this.data.book, this.clock(), "failed");
      this.opts.onCall?.("ended", id, this.clock(), "interrupted");
      this.save();
      this.notify("missed");
    }
    if (s.active && s.mode === "rehearsal") stop(s, this.clock());
    if (s.active && s.mode !== "demo") {
      s.health = "degraded";
      s.current = undefined;
      s.pending = s.clearSince = undefined;
      const r = latest(s);
      if (r) r.interrupted = true;
      log(s, "gap", this.clock());
      if (expired(s, this.clock())) stop(s, this.clock(), true);
      this.notify("health");
    }
    this.save();
  }
  private get state() {
    return this.data.book.state;
  }
  private save() {
    if (!this.stopped) this.store.commit(this.data, this.now());
  }
  get active() { return this.state.active; }
  resetConnection() {
    if (this.active) throw Error("active");
    this.data.push = undefined;
    this.data.book.consentAt = undefined;
    this.checked = undefined;
    this.save();
  }
  get available() {
    const s = this.state;
    return (
      !this.stopped && (!s.active || (this.now() - s.now <= 5000 && !["degraded", "unsupported"].includes(s.health)))
    );
  }
  private retain() {
    const now = this.now();
    prune(this.state, now);
    if (this.data.lows) this.data.lows = this.data.lows.filter(l => now - l.at < 3 * 86400000);
  }
  get view(): View {
    this.retain();
    const { phone, vapid, classify } = this.opts;
    return structuredClone({
      ...this.data.book,
      serverNow: this.now(),
      config: {
        phone: phone?.suffix,
        from: phone?.from,
        callsLeft: phone
          ? Math.max(0, (this.opts.maxCalls ?? 5) - this.data.calls.filter((at) => this.now() - at < 86400000).length)
          : undefined,
        vapid,
        push: !!this.data.push,
        ai: !!classify,
        checked: this.checked,
      },
    });
  }
  start() {
    if (this.timer) return;
    if (this.state.active) this.opts.feed?.start(() => this.wake());
    this.timer = setInterval(() => this.wake(), 1000);
    this.wake();
  }
  close() {
    this.stopped = true;
    clearInterval(this.timer);
    this.opts.feed?.stop();
    if (this.data.book.call) this.opts.phone?.hangup(this.data.book.call.id);
    this.store.close();
  }
  private wake() {
    if (this.stopped) return;
    void this.tick().catch(() => {
      console.error("Watch tick failed. Check storage and feed configuration.");
      process.exitCode = 1;
    });
  }
  private now() {
    return this.state.mode === "demo" ? Math.max(this.clock() + this.shift, this.state.now) : this.clock();
  }
  private texted = -Infinity;
  private notify(kind: Kind) {
    if (kind === "missed") this.textMissed();
    const sub = this.data.push,
      push = this.opts.push;
    if (!sub || !push || this.state.mode === "demo") return;
    void push(sub, this.state.rule.lang, kind).catch((e) => {
      if (this.stopped || sub.endpoint !== this.data.push?.endpoint) return;
      if (e?.statusCode === 404 || e?.statusCode === 410) this.data.push = undefined;
      log(this.state, "pushFailed", this.now());
      this.save();
    });
  }
  private textMissed() {
    const s = this.state,
      text = this.opts.text;
    if (!text || !pstn(s.mode) || this.now() - this.texted < TEXT_GAP) return;
    this.texted = this.now();
    const at = this.now();
    void text(missedText(s.rule.lang, s.mode === "rehearsal")).then(
      () => {
        if (this.stopped) return;
        log(this.state, "texted", at);
        this.save();
      },
      (e: Error) => {
        // "rate": a text went out less than ten minutes ago (counted in the database, so a restart or
        // a settings change does not reset it). Nothing failed.
        if (this.stopped || e?.message === "rate") return;
        log(this.state, "textFailed", this.now());
        this.save();
      },
    );
  }
  async subscribe(value: unknown) {
    if (!this.opts.push || !this.opts.vapid || this.state.mode === "demo") throw Error("push");
    const sub = subscription(value);
    await this.opts.push(sub, this.state.rule.lang, "test");
    this.data.push = sub;
    this.save();
  }
  private unlink(id: number) {
    this.pairing = undefined;
    // A talk-through belongs to one call; a recall for the same incident starts fresh.
    if (this.talking?.id === id) this.talking = undefined;
    this.turn++;
    this.opts.phone?.hangup(id);
  }
  async inspect() {
    if (!this.opts.feed || this.state.active || this.clock() - this.lastProbe < 3000) throw Error("probe");
    this.lastProbe = this.clock();
    this.checked = undefined;
    const sample = await this.opts.feed.inspect();
    if (!this.state.active)
      this.checked = typeof sample === "object" && !valid(sample, this.clock()) ? "unavailable" : sample;
  }
  command(a: Action) {
    if (this.stopped) throw Error("closed");
    if (!a || typeof a !== "object") throw Error("action");
    const b = this.data.book,
      s = b.state,
      now = this.now(),
      call = b.call;
    if (a.type === "erase") {
      if (s.active || call) throw Error("active");
      this.data.book = create(s.mode, now, s.rule.lang);
      this.checked = undefined;
      this.data.push = undefined;
      this.data.lows = [];
      this.opts.onErase?.();
    } else if (a.type === "arm" && s.mode === "live" && !this.data.push) throw Error("push");
    else if (a.type === "verify" && pstn(s.mode)) {
      const pair = this.pairing;
      if (!pair || !call || call.stage !== "verify" || pair.id !== a.id) throw Error("call");
      if (pair.pin !== a.code) {
        const incident = latest(s);
        if (incident?.id === a.id) incident.wrongCodes = (incident.wrongCodes ?? 0) + 1;
        if (++pair.attempts >= 3) {
          finishCall(b, now, "failed");
          this.unlink(pair.id);
          this.opts.onCall?.("ended", pair.id, now, "verification_failed");
          this.save();
          this.notify("missed");
        }
        throw Error("code");
      }
      accept(b, now, a.id);
      this.pairing = undefined;
      this.save();
      void this.reply(a.id, "", true);
      return;
    } else {
      if (a.type === "arm" && !simulated(s.mode)) {
        if (!this.checked || typeof this.checked !== "object" || now - this.checked.at > 60000) throw Error("probe");
        if (s.mode === "shadow" && a.arm !== "dialog") throw Error("mode");
        this.checked = undefined;
      }
      const r = a.type === "ack" && latest(s)?.id === a.id ? latest(s) : undefined,
        acked = r ? [r.acknowledged, r.reacknowledged].join() : undefined;
      change(b, a, now);
      if (r && acked !== undefined && acked !== [r.acknowledged, r.reacknowledged].join())
        this.opts.onAck?.(r.id, now, r.checkpoint?.at === undefined ? undefined : r.checkpoint);
      if (a.type === "advance" || a.type === "walkthrough") this.shift = Math.max(0, b.state.now - this.clock());
    }
    this.save();
    if (call && !b.call) {
      this.unlink(call.id);
      this.opts.onCall?.("ended", call.id, now, a.type === "screen" ? "screen" :
        call.stage === "talk" ? "completed" : a.type === "hangup" ? "unverified" : "canceled");
      if (a.type === "hangup" && call.stage !== "talk") this.notify("missed");
    }
    if (a.type === "stop") this.opts.feed?.stop();
    if (a.type === "arm") this.opts.feed?.start(() => this.wake());
    if ((a.type === "arm" || a.type === "simulate") && s.mode !== "demo") this.wake();
  }
  private async read(force: boolean): Promise<Observation> {
    if (simulated(this.state.mode)) return readSample(this.data.book, this.clock());
    try {
      return await this.opts.feed!.read(force);
    } catch {
      return "unavailable";
    }
  }
  private commitEffects(effects: Effect[], now: number) {
    const b = this.data.book,
      s = b.state;
    const old = b.call;
    const event = latest(s);
    if (event && event.pushConfigured === undefined && effects.includes("notify"))
      event.pushConfigured = !!this.opts.push && !!this.data.push;
    if (effects.includes("disconnect") && old) {
      finishCall(b, now, "canceled");
      this.unlink(old.id);
      this.opts.onCall?.("ended", old.id, now, "canceled");
    }
    if (!s.active) {
      this.opts.feed?.stop();
      b.consentAt = undefined;
    }
    let dial: Dial | undefined;
    const r0 = latest(s);
    // A second call while this incident's call is still on the line: that call already speaks the current
    // reading, and a verified call announces the crossing itself.
    if (effects.includes("dial") && r0 && b.call && b.call.id === r0.id) {
      effects = effects.filter((e) => e !== "dial");
      r0.delivery = b.call.stage === "talk" ? "verified" : b.call.stage === "verify" ? "connected" : "ringing";
    }
    if (effects.includes("dial")) {
      const r = latest(s)!;
      this.data.calls = this.data.calls.filter((t) => now - t < 86400000);
      const seconds = s.rule.continuous ? 120 : Math.min(120, Math.floor((s.rule.until - now) / 1000));
      if (
        !pstn(s.mode) ||
        !s.active ||
        !b.consentAt ||
        b.call ||
        seconds < 10 ||
        this.data.calls.length >= (this.opts.maxCalls ?? 5)
      ) {
        r.delivery = "limited";
        log(s, "limited", now);
      } else {
        const id = r.id,
          lang = s.rule.lang;
        const pin = String(randomInt(1000, 10000));
        const digits = pin
          .split("")
          .map((d) => (lang === "ko" ? "영일이삼사오육칠팔구"[Number(d)] : d))
          .join(", ");
        const prompt =
          lang === "ko"
            ? "반스 AI입니다. " +
              (s.mode === "rehearsal" ? "모의 훈련입니다. " : "설정하신 감시 기준에 도달했어요. ") +
              "반스 앱에서 이번 통화를 확인해 주세요. 통화 번호는 " +
              digits +
              ". 다시, " +
              digits +
              "."
            : "This is Banns AI. " +
              (s.mode === "rehearsal" ? "This is a drill. " : "Your watch limit was reached. ") +
              "Confirm this call in the Banns app. Your call number is " +
              digits +
              ". Again, " +
              digits +
              ".";
        this.pairing = { id, pin, attempts: 0 };
        this.data.calls.push(now);
        recordAttempt(s, now);
        b.call = { id, stage: "ringing", expires: now + (seconds + 25) * 1000 };
        dial = { id, lang, prompt, seconds };
        this.opts.onCall?.("dialed", id, now);
      }
    }
    this.save();
    if (
      s.logs[0]?.kind === "expired" &&
      s.logs[0].at === now &&
      s.records.some((r) => r.revision === s.revision && !r.rating)
    )
      this.notify("review");
    if (effects.includes("notify")) this.notify(s.health === "ok" ? "risk" : "health");
    if (effects.includes("dial") && !dial) this.notify("missed");
    if (dial) {
      const id = dial.id;
      void this.opts.phone!.dial(dial).catch(() => this.ended(id, true));
    }
  }
  async tick() {
    if (this.stopped) return;
    const b = this.data.book,
      s = b.state,
      now = this.now();
    if (!s.active) return;
    if (s.mode === "demo") {
      stepDemo(b, now);
      this.low();
      this.save();
      return;
    }
    if (expired(s, now)) {
      this.commitEffects(stop(s, now, true), now);
      return;
    }
    if (b.call && b.call.expires <= now) this.ended(b.call.id);
    if (this.reading) {
      this.again = true;
      return;
    }
    this.reading = true;
    const rev = s.revision;
    const current = () => !this.stopped && this.state === s && s.active && s.revision === rev;
    try {
      const sample = await this.read(false);
      if (!current()) return;
      // Allow the two sockets to open before sending a first "unavailable" alert.
      if (s.health === "idle" && sample === "unavailable" && this.clock() - s.now < 5000) return;
      const effects = observe(s, sample, this.clock());
      this.low();
      this.commitEffects(effects, this.clock());
      this.announce();
      if (!effects.includes("recheck") || !current()) return;
      const checked = await this.read(true);
      // Consent, expiry, current incident and ACK can change while awaiting I/O.
      if (!current()) return;
      this.commitEffects(observe(s, checked, this.clock(), true), this.clock());
    } finally {
      this.reading = false;
      if (this.again) {
        this.again = false;
        this.wake();
      }
    }
  }
  connected(id: number) {
    if (this.stopped) return false;
    const b = this.data.book;
    if (!b.call || b.call.id !== id || b.call.stage !== "ringing" || expired(this.state, this.clock())) return false;
    b.call.stage = "verify";
    const r = b.state.records.find((x) => x.id === id)!;
    r.connected = this.now();
    r.delivery = "connected";
    log(b.state, "linked", this.now(), id);
    this.save();
    this.opts.onCall?.("connected", id, this.now());
    return true;
  }
  ended(id: number, failed = false) {
    if (this.stopped || this.data.book.call?.id !== id) return;
    const unverified = this.data.book.call.stage !== "talk";
    finishCall(this.data.book, this.now(), failed ? "failed" : undefined);
    this.unlink(id);
    this.save();
    this.opts.onCall?.("ended", id, this.now(), failed ? "failed" : unverified ? "unverified" : "completed");
    if (unverified || failed) this.notify("missed");
  }
  interrupt() {
    this.turn++;
  }
  private inCall(id: number) {
    const c = this.data.book.call,
      s = this.state;
    return (
      !this.stopped &&
      c &&
      c.id === id &&
      c.stage === "talk" &&
      this.now() < c.expires &&
      s.active &&
      !expired(s, this.now())
    );
  }
  /** Keeps the closest reading to liquidation per hour while the watch is on (saved with the next commit). */
  private low() {
    const s = this.state,
      c = s.current;
    if (!s.active || s.health !== "ok" || !c) return;
    const pct = distance(c),
      lows = (this.data.lows ??= []);
    const last = lows[lows.length - 1];
    if (last && Math.floor(last.at / 3600000) === Math.floor(c.at / 3600000)) {
      if (pct < last.pct) lows[lows.length - 1] = { pct, at: c.at };
    } else lows.push({ pct, at: c.at });
  }
  /** What the morning brief reads: the watch as stored, and the closest readings. */
  get record() {
    this.retain();
    return { state: structuredClone(this.state), lows: [...(this.data.lows ?? [])], push: !!this.data.push };
  }
  /** A push for something outside the watch itself (the morning brief). */
  tell(kind: "brief") {
    this.notify(kind);
  }
  /**
   * Turn the watch on from a scheduled task, until `end` (HH:MM KST) at `threshold` percent. It reuses
   * how the owner last armed it in the app (call or push, delay, language): the first night must be
   * armed in the app, where the owner agrees to calls.
   */
  async armScheduled(threshold: number, end: string, due = this.now()) {
    const until = nextKst(due, end);
    if (this.now() >= until) return "expired";
    // Real calls and live account reads require this night's explicit approval in the app.
    if (this.state.mode !== "demo") return "manual";
    const s = this.state;
    if (s.active) return "already";
    if (!s.logs.some((l) => l.kind === "armed")) throw Error("first");
    const t = Math.min(3, Math.max(1, Math.round(Number(threshold) * 10) / 10 || 3));
    if (this.now() >= until) return "expired";
    this.command({
      type: "arm",
      threshold: t,
      end,
      delay: s.rule.delay,
      lang: s.rule.lang,
      arm: s.rule.arm,
      // A scheduled night needs one night armed by hand first, where both were given.
      consent: true,
      backup: true,
    });
    return "armed";
  }
  /** Closed trades for the habits, when the account connection can read them. */
  async trades() {
    return this.opts.feed?.trades ? this.opts.feed.trades() : ("not_connected" as const);
  }
  /** A fresh reading for the chat assistant: the exchange (read-only) or the simulated sample. */
  async fresh(): Promise<Observation> {
    try {
      if (!this.state.active && this.opts.feed) return await this.opts.feed.inspect();
      return await this.read(true);
    } catch {
      return "unavailable";
    }
  }
  /** During a verified call, say it first when the position crosses into or out of the limit or the 1% band. */
  private announce() {
    const c = this.data.book.call,
      s = this.state,
      now = this.clock();
    if (s.rule.arm === "fixed" || !c || !this.inCall(c.id) || s.health !== "ok" || !s.current || !valid(s.current, now)) return;
    const to = band(s.current, s.rule.threshold);
    if (this.heard?.id !== c.id) {
      this.heard = { id: c.id, band: to, at: now };
      return;
    }
    if (to === this.heard.band || now - this.heard.at < 10000) return;
    const words = shift(s.current, this.heard.band, to, s.rule.threshold, s.rule.lang);
    this.heard = { id: c.id, band: to, at: now };
    if (words) this.opts.phone?.speak(c.id, words);
  }
  /** A question typed in the app during a call. A typed goodbye ends the phone call too. */
  async ask(text: string, id: number) {
    this.closing = undefined;
    const words = await this.question(text, id);
    if (this.closing === id) {
      this.closing = undefined;
      this.opts.phone?.close?.(id, 0);
    }
    return words;
  }
  async question(text: string, id: number) {
    const s = this.state;
    if (!this.inCall(id) || typeof text !== "string" || text.length > 400) throw Error("call");
    const r = s.records.find((x) => x.id === id);
    if (s.rule.arm === "fixed")
      return s.rule.lang === "ko"
        ? "고정 안내 훈련입니다. 앱에서 확인해 주세요."
        : "This is a fixed voice drill. Check the app.";
    // Local rules only: the model never acknowledges for the owner.
    if (acknowledges(text)) {
      if (s.open === id) this.command({ type: "ack", id });
      this.closing = id;
      return s.open === id || r?.acknowledged !== undefined
        ? closing(
            s.records.find((x) => x.id === id),
            s.rule.lang,
          )
        : s.rule.lang === "ko"
          ? "알겠어요. 끊을게요."
          : "All right. Goodbye.";
    }
    // The model label (when the local rules cannot place it) and the exchange read run side by side,
    // so a question waits for the slower of the two, not both. A label that needs no data wastes one read.
    const lang = s.rule.lang;
    // Mid talk-through: the owner's reply is the answer to the question asked, unless it is a question itself.
    const t = this.talking?.id === id && !this.talking.done ? this.talking : undefined;
    // "청산이 뭐예요?": the word in plain words, no account read needed.
    const term = explains(text, lang);
    if (term) return t ? term + talkPending(t.talk, lang) : term;
    if (t && answersTalk(text)) {
      const step = talkNext(t.talk, text, lang);
      if (step.done) t.done = true;
      return step.words;
    }
    const [kind, next] = await Promise.all([(this.opts.classify ?? localOnly)(text), this.read(true)]);
    if (!this.inCall(id)) throw Error("call");
    if (r) {
      const counts = r.questions ??= { total: 0, ambiguous: 0, resolved: 0 };
      counts.total++;
      if (classify(text) === "unknown") {
        counts.ambiguous++;
        if (kind !== "unknown") counts.resolved++;
      }
    }
    // The first trade urge or order on a call is talked through; after that, a short read-only answer.
    if (kind === "trade" && weighs(text) && this.talking?.id !== id) {
      const start = talkStart(text, lang);
      this.talking = { id, talk: start.talk };
      return start.words;
    }
    const view: State = {
      ...s,
      current: typeof next === "object" ? next : undefined,
      health: typeof next === "object" ? "ok" : next === "closed" ? "closed" : "degraded",
    };
    const words = answer(view, kind, this.clock(), r);
    // "How about now?" also says how the gap moved since the first alert.
    const since = kind === "now" ? sinceAlert(view, this.clock(), r) : undefined;
    const said = since ? words + " " + since : words;
    // A question in the middle of a talk-through is answered, then the waiting question comes back.
    return t ? said + talkPending(t.talk, lang) : said;
  }
  async reply(id: number, text: string, first = false) {
    if (!this.inCall(id)) return;
    const s = this.state;
    if (!first && s.rule.arm === "fixed") return;
    const turn = ++this.turn;
    this.closing = undefined;
    try {
      let words: string;
      if (first) {
        const next = await this.read(true);
        const snapshot: State = {
          ...s,
          current: typeof next === "object" ? next : undefined,
          health: typeof next === "object" ? "ok" : next === "closed" ? "closed" : "degraded",
        };
        const r = s.records.find((x) => x.id === id);
        words = opening(snapshot, this.clock(), r);
        if (snapshot.current && snapshot.health === "ok")
          this.heard = { id, band: band(snapshot.current, s.rule.threshold), at: this.clock() };
      } else words = await this.question(text, id);
      if (turn === this.turn && this.inCall(id)) {
        this.opts.phone?.speak(id, words);
        if (this.closing === id) {
          this.closing = undefined;
          // Roughly how long the voice takes to say it: Korean syllables are slower than English letters.
          this.opts.phone?.close?.(id, 1500 + words.length * (s.rule.lang === "ko" ? 150 : 65));
        }
      }
    } catch {
      if (this.inCall(id)) this.ended(id, true);
    }
  }
}
