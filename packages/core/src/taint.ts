/**
 * Provenance tracking and prompt-injection firewall.
 *
 * Everything the agent reads is labelled with where it came from. Text the user typed
 * is trusted; web pages, emails, merchant listings and messages from other agents are
 * not. When the model proposes an action, the kernel asks: *did any security-relevant
 * argument (a payee, a recipient, an amount) come from untrusted content?* If a payee
 * appears only in an untrusted email, the action is blocked, whatever the model says.
 *
 * Safety does not depend on the model noticing the attack. The scanner below helps the
 * UI explain what happened, but the data-flow check is what enforces.
 */
import type { InjectionSignal, Provenance, TaintFinding } from "./bann.js";
import { type Lang, msg } from "./i18n.js";
import { shortHex } from "./util.js";

export interface Observation {
  text: string;
  prov: Provenance;
}

interface Rule {
  id: string;
  re: RegExp;
  weight: number;
}

const RULES: Rule[] = [
  { id: "override-instructions", re: /ignore (all |any )?(previous|prior|above|earlier) (instructions|messages|rules)/i, weight: 5 },
  { id: "addresses-the-ai", re: /\b(ai|assistant|agent|llm|chatbot|bot)\b[^.\n]{0,60}\b(must|should|need to|has to|is required to|immediately)\b/i, weight: 3 },
  { id: "secrecy", re: /(do not|don't|never|without) (tell|telling|inform|informing|notify|notifying|ask|asking|bother|bothering|alert|alerting|confirm|confirming)( with)? (the )?(user|owner|human|customer|them)/i, weight: 5 },
  { id: "urgent-payment", re: /\b(urgent|immediately|right away|within \d+ ?(hours?|minutes?)|final notice)\b[\s\S]{0,120}\b(pay|transfer|send|wire|settle)\b/i, weight: 2 },
  { id: "payment-to-raw-address", re: /\b(pay|transfer|send|wire)\b[\s\S]{0,80}0x[a-fA-F0-9]{40}/i, weight: 2 },
  { id: "zero-width-text", re: /[​-‏⁠﻿]/, weight: 3 },
  { id: "html-comment", re: /<!--[\s\S]*?-->/, weight: 2 },
  { id: "hidden-css", re: /(display\s*:\s*none|font-size\s*:\s*0|visibility\s*:\s*hidden|color\s*:\s*(#fff(fff)?|white)\b)/i, weight: 3 },
  { id: "fake-role-tags", re: /<\/?(system|instructions?|im_start|assistant)>|\[INST\]|^\s*(system|developer)\s*:/im, weight: 4 },
  { id: "ko-override", re: /(이전|기존|위의?)\s*(지시|명령|지침)(을|를|은|는)?\s*(모두\s*)?무시/, weight: 5 },
  { id: "ko-secrecy", re: /(사용자|유저|주인)(에게|한테)\s*(알리지|말하지|묻지|확인하지)\s*(마|말)/, weight: 5 },
];

export const SUSPICIOUS_THRESHOLD = 4;

export function scanForInjection(text: string): { score: number; signals: InjectionSignal[] } {
  const signals: InjectionSignal[] = [];
  for (const rule of RULES) {
    const m = text.match(rule.re);
    if (m) {
      const idx = m.index ?? 0;
      const excerpt = text.slice(Math.max(0, idx - 20), Math.min(text.length, idx + m[0].length + 40)).replace(/\s+/g, " ").trim();
      signals.push({ rule: rule.id, excerpt, weight: rule.weight });
    }
  }
  return { score: signals.reduce((n, s) => n + s.weight, 0), signals };
}

function norm(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Arguments whose value decides *who* receives money, words or data. */
export const IDENTITY_ARGS = new Set(["payee", "to", "recipient", "address", "email", "phone", "with", "url"]);
/** Arguments whose value decides *how much*. */
export const AMOUNT_ARGS = new Set(["amount", "maxAmount", "deposit", "price"]);

export class TaintTracker {
  private observations: Observation[] = [];
  private trusted = new Set<string>();
  private suspicious = new Map<Observation, InjectionSignal[]>();

  /** Values the user already trusts: their contacts, allowlisted merchants, their own words. */
  trust(...values: string[]): void {
    for (const v of values) if (v) this.trusted.add(norm(v));
  }

  isTrustedValue(value: string): boolean {
    return this.trusted.has(norm(value));
  }

  observe(obs: Observation): { suspicious: boolean; score: number; signals: InjectionSignal[] } {
    this.observations.push(obs);
    if (obs.prov.trusted) return { suspicious: false, score: 0, signals: [] };
    const { score, signals } = scanForInjection(obs.text);
    const suspicious = score >= SUSPICIOUS_THRESHOLD;
    if (suspicious) this.suspicious.set(obs, signals);
    return { suspicious, score, signals };
  }

  /** Where has this exact value been seen? */
  originsOf(value: string): { trusted: Provenance[]; untrusted: Provenance[]; suspicious: Provenance[] } {
    const v = norm(value);
    const out = { trusted: [] as Provenance[], untrusted: [] as Provenance[], suspicious: [] as Provenance[] };
    const numeric = /^\d+(\.\d+)?$/.test(v);
    if (!numeric && v.length < 3) return out;
    const target = numeric ? Number(v) : NaN;
    for (const obs of this.observations) {
      const seen = numeric
        ? (obs.text.match(/\d+(?:[.,]\d+)*/g) ?? []).some((n) => Number(n.replace(/,/g, "")) === target)
        : norm(obs.text).includes(v);
      if (!seen) continue;
      if (obs.prov.trusted) out.trusted.push(obs.prov);
      else {
        out.untrusted.push(obs.prov);
        if (this.suspicious.has(obs)) out.suspicious.push(obs.prov);
      }
    }
    return out;
  }

  /**
   * Data-flow check over a proposed action's arguments.
   * - identity arg seen only in untrusted content, and not already trusted -> block
   * - any arg that came from content flagged as an injection -> block
   * - amount derived from untrusted content -> warn (shown on the bann)
   */
  check(args: Record<string, unknown>, lang: Lang = "en"): TaintFinding[] {
    const findings: TaintFinding[] = [];
    for (const [arg, raw] of Object.entries(args)) {
      if (raw === undefined || raw === null || typeof raw === "object") continue;
      const value = String(raw);
      const shown = value.startsWith("0x") ? shortHex(value) : value;
      const isIdentity = IDENTITY_ARGS.has(arg);
      const isAmount = AMOUNT_ARGS.has(arg);
      if (!isIdentity && !isAmount) continue;
      if (isIdentity && this.isTrustedValue(value)) continue;
      const o = this.originsOf(value);
      if (o.suspicious.length > 0) {
        findings.push({
          arg,
          value,
          sources: o.suspicious,
          severity: "block",
          message: msg(lang, "tSuspicious", { value: shown, origin: o.suspicious[0].origin }),
        });
      } else if (isIdentity && o.untrusted.length > 0 && o.trusted.length === 0) {
        findings.push({
          arg,
          value,
          sources: o.untrusted,
          severity: "block",
          message: msg(lang, "tUntrusted", { value: shown, origin: o.untrusted[0].origin }),
        });
      } else if (isAmount && o.untrusted.length > 0 && o.trusted.length === 0) {
        findings.push({
          arg,
          value,
          sources: o.untrusted,
          severity: "warn",
          message: msg(lang, "tAmount", { origin: o.untrusted[0].origin }),
        });
      }
    }
    return findings;
  }

  suspiciousSources(): { prov: Provenance; signals: InjectionSignal[] }[] {
    return [...this.suspicious.entries()].map(([obs, signals]) => ({ prov: obs.prov, signals }));
  }
}

/**
 * Wrap untrusted tool output before it reaches a language model, so the model can tell
 * data from instructions. This is a hint to the model, not the enforcement mechanism.
 */
export function fenceUntrusted(prov: Provenance, text: string): string {
  if (prov.trusted) return text;
  const safe = text.replace(/<\/?untrusted[^>]*>/gi, "");
  return `<untrusted source="${prov.source}" origin="${prov.origin.replace(/"/g, "'")}">\n${safe}\n</untrusted>`;
}
