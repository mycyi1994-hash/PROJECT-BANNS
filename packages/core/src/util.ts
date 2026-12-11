import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

export { bytesToHex, hexToBytes, utf8ToBytes };

export type Hex = `0x${string}`;

/** JSON value that can be canonically encoded. bigint is encoded as a decimal string. */
export type Json =
  | string
  | number
  | boolean
  | null
  | bigint
  | Json[]
  | { [key: string]: Json | undefined };

/**
 * Deterministic JSON encoding: object keys are sorted, `undefined` fields are dropped,
 * bigint becomes a decimal string. Two parties that hold the same object always hash
 * the same bytes, which is what lets an approval signature bind an exact intent.
 */
export function canonicalJson(value: Json | unknown): string {
  return JSON.stringify(normalize(value));
}

function normalize(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v === undefined) continue;
      out[key] = normalize(v);
    }
    return out;
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new Error("canonicalJson: non-finite number");
  }
  return value;
}

export function sha256Hex(data: string | Uint8Array): Hex {
  const bytes = typeof data === "string" ? utf8ToBytes(data) : data;
  return `0x${bytesToHex(sha256(bytes))}`;
}

export function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function randomHex(n = 32): Hex {
  return `0x${bytesToHex(randomBytes(n))}`;
}

export function strip0x(hex: string): string {
  return hex.startsWith("0x") ? hex.slice(2) : hex;
}

export function hexToU8(hex: string): Uint8Array {
  return hexToBytes(strip0x(hex));
}

export function u8ToHex(bytes: Uint8Array): Hex {
  return `0x${bytesToHex(bytes)}`;
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

/** 18-decimal fixed point helpers (USDT on BNB Chain uses 18 decimals). */
export const TOKEN_DECIMALS = 18;
const UNIT = 10n ** BigInt(TOKEN_DECIMALS);

export function toUnits(amount: number | string): bigint {
  const s = typeof amount === "number" ? amount.toFixed(6) : amount;
  const [whole, frac = ""] = s.split(".");
  const fracPadded = (frac + "0".repeat(TOKEN_DECIMALS)).slice(0, TOKEN_DECIMALS);
  const sign = whole.startsWith("-") ? -1n : 1n;
  const w = BigInt(whole.replace("-", "") || "0");
  return sign * (w * UNIT + BigInt(fracPadded || "0"));
}

export function fromUnits(units: bigint, maxFraction = 2): string {
  const sign = units < 0n ? "-" : "";
  const abs = units < 0n ? -units : units;
  const whole = abs / UNIT;
  const frac = abs % UNIT;
  if (maxFraction === 0) return `${sign}${whole}`;
  const fracStr = frac.toString().padStart(TOKEN_DECIMALS, "0").slice(0, maxFraction);
  const trimmed = fracStr.replace(/0+$/, "");
  return trimmed ? `${sign}${whole}.${trimmed}` : `${sign}${whole}`;
}

export function shortHex(hex: string, chars = 4): string {
  if (hex.length <= 2 + chars * 2) return hex;
  return `${hex.slice(0, 2 + chars)}…${hex.slice(-chars)}`;
}

export function containsHangul(text: string): boolean {
  return /[ㄱ-ㆎ가-힣]/.test(text);
}
