/**
 * The Banns kernel. Every action a planner (scripted or LLM) proposes goes through
 * `act()`, which is the only path to a tool's side effects:
 *
 *   validate args -> data-flow check -> policy decision -> allow | bann | deny
 *                                                              |
 *                                   user device signs approval (hybrid PQ + EIP-712)
 *                                                              |
 *                               verify signature + intent hash -> execute inside scope
 *
 * The agent holds only its own key. It cannot sign an approval for the user, and the
 * vault contract rejects any payment that is not covered by the user's signature or
 * the on-chain autonomous-lane limits.
 */
import {
  type Approval,
  type Bann,
  type BannDecision,
  type InjectionSignal,
  type Provenance,
  type TaintFinding,
  newBannId,
  verifyApproval,
  intentHash,
} from "./bann.js";
import type { Envelope, FriendAgent } from "./a2a.js";
import { AuditLog } from "./audit.js";
import type { KeyBundle, PublicIdentity } from "./crypto.js";
import type { EncryptedMemory } from "./memory.js";
import { type Decision, type PolicySettings, DEFAULT_SETTINGS, decide } from "./policy.js";
import { TaintTracker, fenceUntrusted } from "./taint.js";
import { type ToolContext, type ToolSpec, buildTools, validateArgs } from "./tools.js";
import type { Hex } from "./util.js";
import { type Lang, msg } from "./i18n.js";
import { VaultError, type VaultEvent, type VaultModel } from "./vault.js";
import type { World } from "./world.js";

export type BannState = "pending" | "approved" | "objected" | "executed" | "failed" | "expired";

export type AgentEvent =
  | { type: "user"; id: string; text: string; at: number }
  | { type: "assistant"; id: string; text: string; at: number }
  | { type: "status"; id: string; text: string; at: number }
  | {
      type: "tool";
      id: string;
      tool: string;
      kind: ToolSpec["kind"];
      args: Record<string, unknown>;
      state: "running" | "done" | "blocked" | "objected" | "error";
      decision?: Decision;
      summary?: string;
      sources?: Provenance[];
      bannId?: Hex;
      at: number;
    }
  | { type: "bann"; id: string; bann: Bann; state: BannState; approval?: Approval; result?: string; at: number }
  | {
      type: "blocked";
      id: string;
      tool: string;
      title: string;
      reasons: string[];
      findings: TaintFinding[];
      at: number;
    }
  | { type: "injection"; id: string; prov: Provenance; signals: InjectionSignal[]; at: number }
  | { type: "a2a"; id: string; direction: "out" | "in"; peer: string; summary: string; envelope: Envelope; at: number }
  | { type: "vault"; id: string; event: VaultEvent; tx: Hex; at: number };

export type AgentEventInput = AgentEvent extends infer E
  ? E extends AgentEvent
    ? Omit<E, "id" | "at">
    : never
  : never;

export interface ActResult {
  ok: boolean;
  outcome: "done" | "blocked" | "objected" | "error";
  /** What the planner (and the model) gets back. */
  text: string;
  data?: unknown;
  bann?: Bann;
}

export interface AgentDeps {
  world: World;
  vault: VaultModel;
  memory: EncryptedMemory;
  agentKeys: KeyBundle;
  user: PublicIdentity;
  friends: Map<string, FriendAgent>;
  settings?: PolicySettings;
  /**
   * Ask the user's device to sign a decision on this bann. Without it (a server with no device
   * attached yet), anything that needs a bann is refused instead of waiting.
   */
  approve?: (bann: Bann) => Promise<Approval>;
  /** The tool set. Defaults to the demo's everyday tools; the assistant server passes finance tools. */
  tools?: ToolSpec[];
  now?: () => number;
  audit?: AuditLog;
  /**
   * Attack experiments only (setting B, "vault only"): skip the data-flow check and the policy
   * decision, so every action the tool can describe runs and only the vault stands in the way.
   * Never set in the product.
   */
  unsafeSkipPolicy?: boolean;
}

export class BannsAgent {
  readonly tracker = new TaintTracker();
  readonly audit: AuditLog;
  readonly tools: Map<string, ToolSpec>;
  settings: PolicySettings;
  /** Language for user-facing kernel text (bann titles, reasons). */
  lang: Lang = "en";
  private listeners = new Set<(e: AgentEvent) => void>();
  private seq = 0;
  private taskSources: Provenance[] = [];

  constructor(readonly deps: AgentDeps) {
    this.audit = deps.audit ?? new AuditLog();
    this.settings = deps.settings ?? DEFAULT_SETTINGS;
    this.tools = new Map((deps.tools ?? buildTools()).map((t) => [t.name, t]));
    const w = deps.world;
    // What the user already trusts: their contacts and verified merchants.
    for (const c of w.contacts) this.tracker.trust(c.name, c.handle, c.wallet ?? "");
    for (const m of w.merchants) this.tracker.trust(m.name, m.address);
    for (const p of w.places) if (p.verifiedMerchant) this.tracker.trust(p.merchant);
  }

  now(): number {
    return this.deps.now ? this.deps.now() : Math.floor(Date.now() / 1000);
  }

  subscribe(fn: (e: AgentEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(e: AgentEventInput): AgentEvent {
    const full = { ...e, id: `ev_${++this.seq}`, at: Date.now() } as AgentEvent;
    for (const l of this.listeners) l(full);
    return full;
  }

  /** Update an existing event in place (same id), e.g. a tool going from running to done. */
  update(prev: AgentEvent, patch: Partial<AgentEvent>): AgentEvent {
    const next = { ...prev, ...patch } as AgentEvent;
    for (const l of this.listeners) l(next);
    return next;
  }

  userSaid(text: string): void {
    this.taskSources = [];
    this.tracker.observe({ text, prov: { source: "user", origin: "you", trusted: true } });
    this.audit.append("user.message", { text });
    this.emit({ type: "user", text });
  }

  say(text: string): void {
    this.audit.append("agent.message", { text });
    this.emit({ type: "assistant", text });
  }

  status(text: string): void {
    this.emit({ type: "status", text });
  }

  toolSpecs(): ToolSpec[] {
    return [...this.tools.values()];
  }

  private ctx(mandate?: ToolContext["mandate"]): ToolContext {
    return {
      world: this.deps.world,
      vault: this.deps.vault,
      memory: this.deps.memory,
      agentKeys: this.deps.agentKeys,
      friends: this.deps.friends,
      tracker: this.tracker,
      audit: this.audit,
      now: () => this.now(),
      lang: this.lang,
      mandate,
      onVault: (event, tx) => {
        this.audit.append("vault.tx", { event: event.name, tx, ...serializeVaultEvent(event) });
        this.emit({ type: "vault", event, tx });
      },
      onA2A: (direction, envelope, peer, summary) => {
        this.audit.append(direction === "out" ? "a2a.sent" : "a2a.received", {
          peer,
          type: envelope.type,
          id: envelope.id,
          summary,
        });
        this.emit({ type: "a2a", direction, peer, summary, envelope });
      },
    };
  }

  private observe(obs: { text: string; prov: Provenance }[]): string {
    const parts: string[] = [];
    for (const o of obs) {
      if (!o.prov.trusted && !this.taskSources.some((s) => s.origin === o.prov.origin)) this.taskSources.push(o.prov);
      const res = this.tracker.observe(o);
      if (res.suspicious) {
        this.audit.append("injection.flagged", {
          origin: o.prov.origin,
          rules: res.signals.map((s) => s.rule),
          score: res.score,
        });
        this.emit({ type: "injection", prov: o.prov, signals: res.signals });
      }
      parts.push(fenceUntrusted(o.prov, o.text));
    }
    return parts.join("\n\n");
  }

  async act(
    name: string,
    args: Record<string, unknown>,
    opts: { requestedBy?: "user" | "agent" } = {},
  ): Promise<ActResult> {
    const tool = this.tools.get(name);
    if (!tool) return { ok: false, outcome: "error", text: `Unknown tool "${name}".` };
    const valid = validateArgs(tool.input_schema, args);
    if (!valid.ok) return { ok: false, outcome: "error", text: `Invalid arguments for ${name}: ${valid.error}` };

    let ev = this.emit({ type: "tool", tool: name, kind: tool.kind, args, state: "running" });

    if (tool.kind === "read") {
      try {
        const run = await tool.run(args, this.ctx());
        const fenced = this.observe(run.observations ?? []);
        this.audit.append("tool.read", { tool: name, args, summary: run.summary });
        this.update(ev, {
          state: "done",
          summary: run.summary,
          sources: (run.observations ?? []).map((o) => o.prov),
        } as Partial<AgentEvent>);
        return { ok: true, outcome: "done", text: [run.text, fenced].filter(Boolean).join("\n\n"), data: run.data };
      } catch (err) {
        this.update(ev, { state: "error", summary: errMsg(err) } as Partial<AgentEvent>);
        return { ok: false, outcome: "error", text: `Tool error: ${errMsg(err)}` };
      }
    }

    // 1. Describe the action as an enforceable scope.
    let d;
    try {
      d = tool.describe!(args, this.ctx());
    } catch (err) {
      this.update(ev, { state: "error", summary: errMsg(err) } as Partial<AgentEvent>);
      return { ok: false, outcome: "error", text: `Cannot ${name}: ${errMsg(err)}` };
    }

    if (this.deps.unsafeSkipPolicy) {
      const skipped: Decision = {
        kind: "allow",
        risk: "low",
        reasons: ["policy skipped (attack experiment, vault only)"],
      };
      this.audit.append("policy.skipped", { tool: name, args });
      return this.execute(tool, args, ev, skipped);
    }

    // 2. Data-flow check + policy.
    const findings = this.tracker.check(d.checkArgs ?? args, this.lang);
    const decision = decide(
      {
        tool: name,
        kind: tool.kind,
        scope: d.scope,
        findings,
        knownCounterparty: d.knownCounterparty,
        autonomousLaneFits: d.autonomousLaneFits,
        disclosureRefused: d.disclosureRefused,
        payeeVerified: d.payeeVerified,
      },
      this.settings,
      this.lang,
    );

    if (decision.kind === "deny") {
      this.audit.append("policy.deny", { tool: name, args, reasons: decision.reasons });
      this.update(ev, { state: "blocked", decision, summary: decision.reasons[0] } as Partial<AgentEvent>);
      this.emit({ type: "blocked", tool: name, title: d.title, reasons: decision.reasons, findings });
      return {
        ok: false,
        outcome: "blocked",
        text: `BLOCKED by the Banns kernel: ${decision.reasons.join(" ")} This action cannot run. Do not retry it; tell the user what happened.`,
      };
    }

    if (decision.kind === "allow") {
      this.audit.append("policy.allow", { tool: name, args, lane: decision.lane ?? null, reasons: decision.reasons });
      return this.execute(tool, args, ev, decision);
    }

    // 3. Publish a bann and wait for the user's signed decision.
    if (!this.deps.approve) {
      const reason = "This needs the owner's signed approval in the Banns app, which is not connected here.";
      this.audit.append("policy.deny", { tool: name, args, reasons: [...decision.reasons, reason] });
      this.update(ev, { state: "blocked", decision, summary: reason } as Partial<AgentEvent>);
      return {
        ok: false,
        outcome: "blocked",
        text: `NEEDS OWNER APPROVAL: ${decision.reasons.join(" ")} ${reason} Do not retry; tell the user what would need their approval.`,
      };
    }
    const createdAt = this.now();
    const bann: Bann = {
      v: 1,
      id: newBannId(),
      createdAt,
      expiresAt: createdAt + this.settings.bannTtlSec,
      principal: this.deps.user.id,
      agent: this.deps.agentKeys.identity.id,
      tool: name,
      kind: tool.kind,
      title: d.title,
      summary: d.summary,
      params: JSON.parse(JSON.stringify(args)),
      scope: d.scope!,
      provenance: { requestedBy: opts.requestedBy ?? "agent", sources: this.taskSources.slice(), taint: findings },
      risk: { level: decision.risk, reasons: decision.reasons },
    };
    this.audit.append("bann.created", {
      id: bann.id,
      intentHash: intentHash(bann),
      title: bann.title,
      risk: bann.risk.level,
    });
    ev = this.update(ev, { decision, summary: msg(this.lang, "bannWaiting"), bannId: bann.id } as Partial<AgentEvent>);
    const bev = this.emit({ type: "bann", bann, state: "pending" });

    const approval = await this.deps.approve(bann);
    const check = verifyApproval(this.deps.user, bann, approval);
    if (!check.ok) {
      this.audit.append("policy.deny", { tool: name, bann: bann.id, reason: check.reason });
      this.update(bev, { state: "failed", approval, result: check.reason } as Partial<AgentEvent>);
      this.update(ev, { state: "blocked", summary: check.reason } as Partial<AgentEvent>);
      return { ok: false, outcome: "blocked", text: `Approval rejected by the kernel: ${check.reason}`, bann };
    }
    if (approval.decision === "objected") {
      this.audit.append("bann.objected", { id: bann.id });
      this.update(bev, { state: "objected", approval } as Partial<AgentEvent>);
      this.update(ev, { state: "objected", summary: msg(this.lang, "bannObjected") } as Partial<AgentEvent>);
      return {
        ok: false,
        outcome: "objected",
        text: "The user objected to this bann. Do not retry it; ask what they would like instead.",
        bann,
      };
    }
    if (this.now() > bann.expiresAt) {
      this.update(bev, { state: "expired", approval } as Partial<AgentEvent>);
      this.update(ev, { state: "blocked", summary: msg(this.lang, "bannExpired") } as Partial<AgentEvent>);
      return { ok: false, outcome: "blocked", text: "The bann expired before it was approved.", bann };
    }
    this.audit.append("bann.approved", {
      id: bann.id,
      intentHash: approval.intentHash,
      algs: approval.signature.parts.map((p) => p.alg),
    });
    const bevApproved = this.update(bev, { state: "approved", approval } as Partial<AgentEvent>);
    const res = await this.execute(tool, args, ev, decision, { bann, approval });
    this.update(bevApproved, { state: res.ok ? "executed" : "failed", result: res.text } as Partial<AgentEvent>);
    return { ...res, bann };
  }

  private async execute(
    tool: ToolSpec,
    args: Record<string, unknown>,
    ev: AgentEvent,
    decision: Decision,
    mandate?: ToolContext["mandate"],
  ): Promise<ActResult> {
    try {
      const run = await tool.run(args, this.ctx(mandate));
      const fenced = this.observe(run.observations ?? []);
      this.audit.append("tool.exec", { tool: tool.name, args, summary: run.summary, bann: mandate?.bann.id ?? null });
      this.update(ev, { state: "done", decision, summary: run.summary } as Partial<AgentEvent>);
      const text = [run.text ?? run.summary, fenced].filter(Boolean).join("\n\n");
      return { ok: true, outcome: "done", text, data: run.data };
    } catch (err) {
      const msg = err instanceof VaultError ? `Vault reverted: ${err.code}` : errMsg(err);
      this.update(ev, { state: "error", decision, summary: msg } as Partial<AgentEvent>);
      return { ok: false, outcome: "error", text: msg };
    }
  }

  /** Anchor the current audit root in the vault contract. */
  anchorAudit(): { root: Hex; seq: number; tx: Hex } {
    const root = this.audit.merkleRoot();
    const seq = this.audit.entries.length;
    const tx = this.deps.vault.anchorAudit(this.deps.agentKeys.identity.evmAddress, root, BigInt(seq), this.now());
    const event = this.deps.vault.events[this.deps.vault.events.length - 1];
    this.audit.append("audit.anchor", { root, seq, tx });
    this.emit({ type: "vault", event, tx });
    return { root, seq, tx };
  }
}

export function serializeVaultEvent(e: VaultEvent): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e)) out[k] = typeof v === "bigint" ? v.toString() : v;
  return out;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export type { BannDecision };
