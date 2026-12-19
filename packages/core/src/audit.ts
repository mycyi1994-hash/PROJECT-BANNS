/**
 * Tamper-evident activity log. Each entry commits to the previous one, so deleting or
 * editing any past entry breaks every hash after it. Periodically the agent anchors the
 * Merkle root of the log on-chain (BannsVault.anchorAudit), which makes the history
 * independently checkable without revealing its contents.
 */
import { type Hex, canonicalJson, sha256Hex } from "./util.js";

export type AuditType =
  | "user.message"
  | "agent.message"
  | "tool.read"
  | "tool.exec"
  | "policy.allow"
  | "policy.deny"
  | "policy.skipped"
  | "bann.created"
  | "bann.approved"
  | "bann.objected"
  | "injection.flagged"
  | "a2a.sent"
  | "a2a.received"
  | "vault.tx"
  | "memory.write"
  | "audit.anchor";

export interface AuditEntry {
  seq: number;
  at: number;
  type: AuditType;
  data: Record<string, unknown>;
  prev: Hex;
  hash: Hex;
}

const GENESIS: Hex = `0x${"0".repeat(64)}`;

export function entryHash(e: Omit<AuditEntry, "hash">): Hex {
  return sha256Hex(canonicalJson({ seq: e.seq, at: e.at, type: e.type, data: e.data, prev: e.prev }));
}

export class AuditLog {
  readonly entries: AuditEntry[] = [];

  append(type: AuditType, data: Record<string, unknown>, at = Date.now()): AuditEntry {
    const prev = this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS;
    const base = { seq: this.entries.length, at, type, data: JSON.parse(canonicalJson(data)) as Record<string, unknown>, prev };
    const entry: AuditEntry = { ...base, hash: entryHash(base) };
    this.entries.push(entry);
    return entry;
  }

  head(): Hex {
    return this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS;
  }

  /** Returns the index of the first broken entry, or -1 if the chain is intact. */
  verify(entries: AuditEntry[] = this.entries): number {
    let prev = GENESIS;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e.seq !== i || e.prev !== prev || entryHash(e) !== e.hash) return i;
      prev = e.hash;
    }
    return -1;
  }

  merkleRoot(entries: AuditEntry[] = this.entries): Hex {
    return merkleRoot(entries.map((e) => e.hash));
  }
}

export function merkleRoot(leaves: Hex[]): Hex {
  if (leaves.length === 0) return GENESIS;
  let level = leaves.slice();
  while (level.length > 1) {
    const next: Hex[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const a = level[i];
      const b = i + 1 < level.length ? level[i + 1] : level[i];
      next.push(sha256Hex(`${a}${b.slice(2)}`));
    }
    level = next;
  }
  return level[0];
}
