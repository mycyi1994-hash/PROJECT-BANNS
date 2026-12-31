import { nextLocal } from "@banns/agent/clock";
import type Anthropic from "@anthropic-ai/sdk";
import { attempts, distance, learn, type State } from "@banns/watch/engine";
import { suggest, writeBrief, type BriefFacts, type BriefIncident, type MarketLine } from "@banns/agent/brief";
import { moment } from "@banns/agent/brain";
import { habits } from "@banns/agent/habits";
import type { VaultClient } from "@banns/agent/chain";
import type { Db, Scope, User } from "./db";
import type { Registry } from "./registry";

/** Different users may progress concurrently, while tasks for one user remain ordered. */
async function pool<T>(items: T[], work: (item: T) => Promise<void>) {
  const queue = items.values();
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    for (const item of queue) await work(item);
  }));
}
const DAY = 86400000;
/** A daily task the server missed (it was down) by more than this skips to the next day. */
const GRACE = 2 * 3600000;
/** How often each user's vault is checked for owner-signed changes that are waiting out their delay. */
const SWEEP = 30 * 60000;

export type VaultReader = Pick<VaultClient, "state" | "queued" | "apply">;

/** Alerts that began inside [from, to). Demo examples are left out. */
export function incidents(s: State, from: number, to: number): BriefIncident[] {
  return s.records
    .filter((r) => !r.example && r.began >= from && r.began < to)
    .map((r) => ({
      began: r.began,
      triggerPct: distance(r.trigger),
      urgent: r.urgent !== undefined,
      called: attempts(r).length > 0,
      acknowledged: r.acknowledged !== undefined,
      recoveredAfter: !r.backInside && r.recovered !== undefined ? Math.round((r.recovered - r.began) / 1000) : undefined,
    }));
}

/** Minutes the watch was on inside [from, to), from its armed/stopped/expired log. */
export function watchedMinutes(s: State, from: number, to: number) {
  const logs = [...s.logs].sort((a, b) => a.at - b.at || a.seq - b.seq);
  let on: number | undefined,
    total = 0;
  const add = (a: number, b: number) => (total += Math.max(0, Math.min(b, to) - Math.max(a, from)));
  for (const l of logs) {
    if (l.kind === "armed") on ??= l.at;
    else if ((l.kind === "stopped" || l.kind === "expired") && on !== undefined) {
      add(on, l.at);
      on = undefined;
    }
  }
  if (on !== undefined && s.active) add(on, to);
  return Math.round(total / 60000);
}

/**
 * Runs each user's scheduled tasks: the night watch (starts now, until its end time), the daily
 * morning brief, the journal check, and applying owner-signed rule changes whose delay has passed.
 */
/** A pass running longer than this is stuck. */
export const STUCK = 5 * 60_000;
export class Scheduler {
  private timer?: NodeJS.Timeout;
  private running = false;
  private swept = new Map<number, number>();
  private pruned = -Infinity;
  private every = 0;
  private beat = -Infinity;
  private now: () => number;
  constructor(
    private o: {
      db: Db;
      registry: Registry;
      /** Prices for the brief. Absent in tests. */
      market?: () => Promise<MarketLine[]>;
      /** The user's vault through their own agent key. Absent without an agent seed. */
      vault?: (u: User) => VaultReader;
      client?: Anthropic;
      discussionOnly?: boolean;
      now?: () => number;
    },
  ) {
    this.now = o.now ?? Date.now;
  }
  start(every = 20000) {
    this.every = every;
    this.o.db.resumeTasks();
    this.timer = setInterval(() => void this.tick(), every);
    void this.tick();
  }
  stop() {
    clearInterval(this.timer);
    this.every = 0;
  }
  /**
   * Started and ticking: the last pass began within three intervals. A long pass counts as alive for up
   * to five minutes; a pass stuck longer (a hung model or RPC call) is not, so /healthz pages the operator.
   * Wall clock.
   */
  alive(now = Date.now()) {
    const since = now - this.beat;
    return this.every > 0 && (since < 3 * this.every || (this.running && since < Math.max(STUCK, 3 * this.every)));
  }
  private checkingNights = false;
  private async drain(nights: boolean) {
    const tasks = this.o.db.due(this.now()).filter(t => (t.kind === "night_watch") === nights);
    let ran = 0;
    const byUser = new Map<number, typeof tasks>();
    for (const t of tasks) {
      if (!byUser.has(t.user)) byUser.set(t.user, []);
      byUser.get(t.user)!.push(t);
    }
    await pool([...byUser.values()], async group => {
      for (const t of group) {
        if (!this.o.db.claim(t.id)) continue;
        ran++;
        const at = this.now();
        try {
          const { result, next } = await this.run(t.user, t.kind, t.args, t.next, at);
          this.o.db.finish(t.id, at, result, next);
        } catch (e) {
          const reason = e instanceof Error ? e.message : "error";
          const daily = t.kind === "morning_brief" || t.kind === "journal_check";
          const next = daily ? following(t.next, at, t.args.at, this.o.db.user(t.user)?.tz) : undefined;
          this.o.db.finish(t.id, at, "failed: " + reason, next, true);
        }
      }
    });
    return ran;
  }
  private async nights() {
    if (this.checkingNights) return 0;
    this.checkingNights = true;
    try { return await this.drain(true); }
    finally { this.checkingNights = false; }
  }
  async tick() {
    if (this.running) return this.nights();
    this.running = true;
    this.beat = Date.now();
    let ran = 0;
    try {
      // 30-day retention for conversations, calls and briefs, checked a few times a day.
      if (this.now() - this.pruned > 6 * 3600000) {
        this.pruned = this.now();
        this.o.db.prune(this.pruned);
      }
      ran += await this.nights();
      await this.sweep();
      ran += await this.drain(false);
    } finally {
      this.running = false;
    }
    return ran;
  }
  private async run(user: number, kind: string, args: Record<string, unknown>, due: number, at: number) {
    const u = this.o.db.user(user);
    if (!u) throw Error("user");
    if (kind === "night_watch") {
      const service = this.o.registry.get(user);
      if (!service) throw Error("setup");
      const result = await service.armScheduled(Number(args.threshold ?? 3), String(args.end), due);
      return { result };
    }
    if (kind === "morning_brief" || kind === "journal_check") {
      // A brief more than two hours late (the server was down) is skipped, not sent at noon.
      const next = following(due, at, args.at, u.tz);
      if (at - due > GRACE) return { result: "skipped", next };
      const id = await this.brief(u, kind === "journal_check" ? "journal" : "morning", at);
      return { result: "brief " + id, next };
    }
    if (kind === "apply_queued") {
      const vault = u.vault.startsWith("watch:") ? undefined : this.o.vault?.(u);
      if (!vault) throw Error("vault");
      const which = args.which === "policy" ? "policy" : "rules";
      const q = await vault.queued();
      const ready = which === "rules" ? q.rules : q.policy;
      if (!ready) return { result: "nothing queued" };
      // Chain time can trail the server clock: try again once the block time has passed.
      if (ready > q.now) return { result: "waiting", next: at + Math.max(60000, ready - q.now) };
      const o = await vault.apply(which);
      this.o.db.scope(user).act("apply_queued", { which }, o.status === "done" ? "executed" : "reverted", at, o.hash);
      return { result: o.status + " " + o.hash };
    }
    throw Error("kind");
  }
  /** For each linked vault, at most every 30 minutes: schedule applying what the owner queued. */
  private async sweep() {
    const vault = this.o.vault;
    if (!vault) return;
    const now = this.now();
    await pool(this.o.db.users(), async id => {
      if (now - (this.swept.get(id) ?? -Infinity) < SWEEP) return;
      this.swept.set(id, now);
      const u = this.o.db.user(id);
      if (!u || u.vault.startsWith("watch:")) return;
      try {
        const q = await vault(u).queued();
        const scope = this.o.db.scope(id);
        for (const which of ["rules", "policy"] as const) {
          const ready = q[which];
          if (!ready) continue;
          const has = scope
            .tasks()
            .some(
              (t) =>
                t.kind === "apply_queued" && t.status === "scheduled" && JSON.parse(String(t.args)).which === which,
            );
          if (!has) scope.addTask("apply_queued", { which }, now + Math.max(0, ready - q.now));
        }
      } catch {
        /* the chain is unreachable: try again next sweep */
      }
    });
  }
  /** Writes one brief for the user now, stores it and sends a push if they have one. Returns its id. */
  async brief(u: User, kind: "morning" | "journal" | "requested", at = this.now()) {
    const scope = this.o.db.scope(u.id);
    // The partner brief is about decisions and principles: no trades or calls belong in it.
    if (this.o.discussionOnly) {
      const ko = u.lang === "ko";
      const rows = scope.reflections();
      const due = rows.filter(row => row.reviewed === null && row.due <= at).length;
      const done = rows.filter(row => row.reviewed !== null && row.reviewed > at - DAY).length;
      const principles = scope.memories().length;
      const text = ko
        ? [due ? `다시 살펴볼 판단이 ${due}건 있어요. 내 기록에서 그때 정한 조건과 실제 결과를 비교해 보세요.` :
          "오늘 검토할 아이디어에서 어떤 사실이 확인되면 생각을 바꾸시겠어요?",
          done ? `지난 24시간 동안 ${done}건을 복기했어요.` : "",
          principles ? `저장한 투자 기준 ${principles}개 중 이번 판단에 적용할 기준을 골라 보세요.` : ""].filter(Boolean).join(" ")
        : [due ? `${due} decisions are ready to revisit in Records. Compare what you expected with what happened.` :
          "What evidence would change your mind about today's idea?",
          done ? `You reviewed ${done} decisions in the past 24 hours.` : "",
          principles ? `Which of your ${principles} saved principles matters today?` : ""].filter(Boolean).join(" ");
      return scope.addBrief(at, {kind, text, by: "partner", facts: { due, done, principles }});
    }
    // The window starts at the last scheduled brief: one asked for at 06:00 must not empty the 07:30
    // brief of the night before it.
    const epoch = scope.epochs.watch;
    const last = scope.briefs(20).find((b) => b.kind !== "requested");
    const from = Math.max(at - DAY, last?.at ?? 0);
    const { facts, history, told } = await this.gather(u, scope, from, at);
    // The 30-second suggestion stands until it is applied, so it is said at most once a week, like a habit.
    const suggestions = suggest(history).filter((x) => x.id !== "wait_longer" || !told.has(x.id));
    const text = await writeBrief(facts, suggestions, this.o.client);
    if (scope.epochs.watch !== epoch || !this.o.db.user(u.id)) throw Error("cleared");
    const id = scope.addBrief(at, { kind, text: text.text, by: text.by, facts, suggestions });
    this.o.registry.get(u.id)?.tell("brief");
    return id;
  }
  private async gather(u: User, scope: Scope, from: number, to: number) {
    const lang = u.lang === "en" ? "en" : "ko";
    const service = this.o.registry.get(u.id);
    const rec = service?.record;
    const calls = scope.calls().map((c) => ({ dialed: Number(c.dialed), connected: c.connected !== null }));
    const night = calls.filter((c) => c.dialed >= from && c.dialed < to);
    const actions = scope.actions().filter((a) => Number(a.at) >= from && Number(a.at) < to);
    let vault: BriefFacts["vault"];
    const reader = u.vault.startsWith("watch:") ? undefined : this.o.vault?.(u);
    if (reader)
      try {
        const [v, q] = await Promise.all([reader.state(), reader.queued()]);
        vault = {
          status: "ok",
          balance: v.balance,
          spentToday: v.spentToday,
          dailyLimit: v.dailyLimit,
          paused: v.paused,
          waiting: [q.rules, q.policy].filter((r) => r > q.now).map((r) => to + (r - q.now)),
          applied: actions
            .filter((a) => a.tool === "apply_queued" && a.verdict === "executed")
            .map((a) => JSON.parse(String(a.args)).which),
        };
      } catch {
        vault = { status: "unavailable" };
      }
    let watch: BriefFacts["watch"];
    if (rec) {
      const s = rec.state;
      const lows = rec.lows.filter((l) => l.at >= from && l.at < to);
      const low = lows.reduce<(typeof lows)[number] | undefined>((m, l) => (!m || l.pct < m.pct ? l : m), undefined);
      watch = {
        active: s.active,
        threshold: s.rule.threshold,
        delay: s.rule.delay,
        watchedMinutes: watchedMinutes(s, from, to),
        closestPct: low?.pct,
        closestAt: low?.at,
        incidents: incidents(s, from, to),
      };
    }
    const facts: BriefFacts = {
      lang,
      from,
      to,
      watch,
      calls: {
        dialed: night.length,
        connected: night.filter((c) => c.connected).length,
        missed: night.filter((c) => !c.connected).length,
      },
      vault,
      actions: {
        done: actions
          .filter((a) => a.verdict === "executed")
          .map((a) => ({ tool: String(a.tool), tx: a.tx === null ? undefined : String(a.tx) })),
        refused: actions
          .filter((a) => a.verdict === "refused")
          .map((a) => ({ tool: String(a.tool), reason: String(a.result ?? "") })),
        blocked: actions.filter((a) => a.verdict === "blocked" || a.verdict === "objected").length,
      },
    };
    const since = to - 3 * DAY;
    const history = {
      delay: rec?.state.rule.delay ?? 15,
      wait: rec ? learn(rec.state) : undefined,
      incidents: rec ? incidents(rec.state, since, to) : [],
      calls: calls.filter((c) => c.dialed >= since && c.dialed < to),
      refusals: scope
        .actions()
        .filter((a) => Number(a.at) >= since && ["refused", "blocked", "objected"].includes(String(a.verdict))).length,
    };
    // A habit is mentioned at most once a week, so the brief does not repeat the same thing every morning.
    const told = new Set(
      scope
        .briefs(10)
        .filter((b) => b.at >= to - 7 * DAY)
        .flatMap((b) => (b.suggestions ?? []).map((x) => x.id)),
    );
    let trades: Awaited<ReturnType<NonNullable<typeof service>["trades"]>> = "not_connected";
    try {
      if (service?.trades) trades = await service.trades();
    } catch {
      trades = "unavailable";
    }
    const found = typeof trades === "string" ? [] : habits(trades).habits.filter((x) => !told.has(x.id));
    // What the user said they would do, and what closed since: the brief asks how it went.
    facts.plans = scope
      .memories()
      .filter((m) => m.kind === "decision" && Number(m.created) >= from && Number(m.created) < to)
      .map((m) => ({ quote: String(m.body), at: Number(m.created) }))
      .slice(-2);
    if (typeof trades !== "string")
      facts.closed = trades
        .filter((x) => x.closedAt >= from && x.closedAt < to)
        .map((x) => ({ side: x.side, holdMinutes: Math.round((x.closedAt - x.openedAt) / 60000), pnl: x.pnl }));
    const market = await this.o.market?.();
    if (market?.length) facts.market = market;
    facts.moment = moment(to, u.tz);
    facts.due = scope
      .reflections()
      .filter((r) => r.reviewed === null && r.due <= to)
      .sort((a, b) => b.due - a.due)
      .slice(0, 2)
      .map(({ thesis, test }) => ({ thesis, test }));
    facts.principles = scope
      .memories()
      .filter((m) => m.kind === "decision")
      .slice(-3)
      .map((m) => String(m.body));
    facts.said = scope
      .history(40)
      .filter((m) => m.role === "user" && m.at > to - 3 * DAY)
      .slice(-8)
      .map((m) => m.body.slice(0, 200));
    return { facts, history: { ...history, habits: found }, told };
  }
}

/**
 * The next daily slot after `at`. With the task's local time and the user's zone, that clock time
 * in that zone (so a daylight-saving change does not shift it); otherwise `due`'s time of day.
 */
export function following(due: number, at: number, hhmm?: unknown, tz?: string) {
  if (typeof hhmm === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) return nextLocal(Math.max(at, due), hhmm, tz);
  let next = due + DAY;
  while (next <= at) next += DAY;
  return next;
}
