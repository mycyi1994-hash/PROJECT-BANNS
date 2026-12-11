/**
 * Private memory. Facts the agent learns about you are encrypted with a key generated on
 * your device (AES-256-GCM). The sync server stores only ciphertext, so neither Banns
 * staff nor a database breach can read your memories. In production the decryption key
 * is released to the agent runtime only inside an attested enclave (TEE); here the
 * browser plays both roles.
 */
import type { Provenance } from "./bann.js";

export interface MemoryRecord {
  id: string;
  createdAt: number;
  source: Provenance["source"];
  iv: string; // base64
  ciphertext: string; // base64
}

export interface MemoryItem {
  id: string;
  createdAt: number;
  source: Provenance["source"];
  text: string;
}

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class EncryptedMemory {
  private records: MemoryRecord[] = [];

  private constructor(private readonly key: CryptoKey) {}

  static async create(): Promise<EncryptedMemory> {
    const key = await globalThis.crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    return new EncryptedMemory(key);
  }

  async add(text: string, source: Provenance["source"], at = Date.now()): Promise<MemoryRecord> {
    const iv = new Uint8Array(12);
    globalThis.crypto.getRandomValues(iv);
    const ct = await globalThis.crypto.subtle.encrypt({ name: "AES-GCM", iv }, this.key, new TextEncoder().encode(text));
    const record: MemoryRecord = {
      id: `mem_${this.records.length + 1}`,
      createdAt: at,
      source,
      iv: b64(iv),
      ciphertext: b64(new Uint8Array(ct)),
    };
    this.records.push(record);
    return record;
  }

  /** What a server (or an attacker with the database) would see. */
  ciphertexts(): MemoryRecord[] {
    return this.records.slice();
  }

  async list(): Promise<MemoryItem[]> {
    const out: MemoryItem[] = [];
    for (const r of this.records) {
      const pt = await globalThis.crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(r.iv) }, this.key, unb64(r.ciphertext));
      out.push({ id: r.id, createdAt: r.createdAt, source: r.source, text: new TextDecoder().decode(pt) });
    }
    return out;
  }

  forget(id: string): boolean {
    const before = this.records.length;
    this.records = this.records.filter((r) => r.id !== id);
    return this.records.length < before;
  }
}
