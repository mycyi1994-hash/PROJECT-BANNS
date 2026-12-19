import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { Sealer } from "./db";

/**
 * Daily database backups, encrypted with a key derived from BANNS_DATA_KEY (AES-256-GCM, whole file),
 * so a copied backups folder reads as nothing without the key. When a user deletes their account, the
 * same rows are deleted from every backup too, so "forget me" does not wait out the seven days.
 */
const MAGIC = Buffer.from("BANNSBK1");
export const KEEP = 7;
const NAME = /^banns-\d{8}\.sqlite\.enc$/;

function seal(key: Buffer, plain: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(MAGIC);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}
function open(key: Buffer, file: Buffer) {
  if (!file.subarray(0, 8).equals(MAGIC)) throw Error("not a Banns backup");
  const d = createDecipheriv("aes-256-gcm", key, file.subarray(8, 20));
  d.setAAD(MAGIC);
  d.setAuthTag(file.subarray(20, 36));
  return Buffer.concat([d.update(file.subarray(36)), d.final()]);
}
const keyOf = (sealer: Sealer) => sealer.derive("backup");

/** A consistent copy (VACUUM INTO works while the server writes), encrypted. Keeps the newest seven. */
export function backup(db: string, dir: string, sealer: Sealer, now = new Date()) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const day = now.toISOString().slice(0, 10).replace(/-/g, "");
  const out = join(dir, "banns-" + day + ".sqlite.enc"),
    tmp = out + ".tmp";
  rmSync(tmp, { force: true });
  const src = new DatabaseSync(db);
  try {
    src.prepare("VACUUM INTO ?").run(tmp);
  } finally {
    src.close();
  }
  try {
    writeFileSync(out + ".part", seal(keyOf(sealer), readFileSync(tmp)), { mode: 0o600 });
    renameSync(out + ".part", out);
  } finally {
    rmSync(tmp, { force: true });
  }
  const all = readdirSync(dir)
    .filter((f) => NAME.test(f))
    .sort()
    .reverse();
  for (const f of all.slice(KEEP)) rmSync(join(dir, f));
  // Copies from before backups were encrypted.
  for (const f of readdirSync(dir)) if (/^banns-\d{8}\.sqlite$/.test(f)) rmSync(join(dir, f));
  return out;
}

/** Deletes one user's rows from every backup (and drops plain-text copies). Returns how many it rewrote. */
export function purge(dir: string, user: number, sealer: Sealer) {
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch {
    return 0;
  }
  let n = 0;
  for (const f of files) {
    const path = join(dir, f);
    if (/^banns-\d{8}\.sqlite$/.test(f)) {
      rmSync(path);
      continue;
    }
    if (!NAME.test(f)) continue;
    const tmp = path + ".purge";
    try {
      writeFileSync(tmp, open(keyOf(sealer), readFileSync(path)), { mode: 0o600 });
      const db = new DatabaseSync(tmp);
      try {
        db.exec("PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;");
        db.prepare("DELETE FROM users WHERE id=?").run(user);
        db.exec("VACUUM");
      } finally {
        db.close();
      }
      writeFileSync(path + ".part", seal(keyOf(sealer), readFileSync(tmp)), { mode: 0o600 });
      renameSync(path + ".part", path);
      n++;
    } catch {
      // A backup that cannot be opened with this key cannot be cleaned: remove it rather than keep the user in it.
      rmSync(path, { force: true });
    } finally {
      rmSync(tmp, { force: true });
      rmSync(tmp + "-wal", { force: true });
      rmSync(tmp + "-shm", { force: true });
    }
  }
  return n;
}

/** Restore: decrypts one backup to a plain SQLite file for the operator. */
export function restore(file: string, out: string, sealer: Sealer) {
  writeFileSync(out, open(keyOf(sealer), readFileSync(file)), { mode: 0o600, flag: "wx" });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const sealer = new Sealer(process.env.BANNS_DATA_KEY);
  const [cmd, a, b] = process.argv.slice(2);
  const dir = process.env.WATCH_DATA_DIR || "/var/lib/banns";
  if (cmd === "restore" && a && b) restore(a, b, sealer);
  else if (!cmd || cmd === "backup") console.log(backup(join(dir, "banns.sqlite"), join(dir, "backups"), sealer));
  else throw Error("usage: backup.ts [backup] | restore <file.enc> <out.sqlite>");
}
