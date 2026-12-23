import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";

/**
 * Sign-in with the device's own lock (Face ID, fingerprint, Windows Hello) through WebAuthn. The device
 * keeps the private key and never shows it; this server stores the public key. No attestation is asked
 * for: which device it is does not matter here, only that the same one comes back.
 * https://www.w3.org/TR/webauthn-3/#sctn-verifying-assertion
 */
const TTL = 5 * 60_000,
  MOST = 5000;
const PRESENT = 0x01,
  VERIFIED = 0x04,
  ATTESTED = 0x40;
const sha = (x: Buffer | string) => createHash("sha256").update(x).digest();
const bytes = (x: unknown, most = 4096) => {
  if (typeof x !== "string" || !/^[A-Za-z0-9_-]+$/.test(x) || x.length > most) throw Error("passkey");
  return Buffer.from(x, "base64url");
};

export class Passkeys {
  private open = new Map<string, number>();
  /** A one-time challenge. Unused ones expire, and the oldest go first when there are too many. */
  challenge(now: number) {
    for (const [c, until] of this.open)
      if (until < now || this.open.size >= MOST) this.open.delete(c);
      else break;
    const c = randomBytes(32).toString("base64url");
    this.open.set(c, now + TTL);
    return c;
  }
  /** The browser's own record of what was asked, by which page. */
  private asked(raw: Buffer, type: string, origins: string[], now: number) {
    const c = JSON.parse(raw.toString("utf8"));
    const until = typeof c.challenge === "string" ? this.open.get(c.challenge) : undefined;
    if (until === undefined || until < now || c.type !== type || !origins.includes(c.origin) || c.crossOrigin === true)
      throw Error("passkey");
    this.open.delete(c.challenge);
    return new URL(c.origin).hostname;
  }
  /** The device's part: made for this site, with the person present and recognised. */
  private device(data: Buffer, host: string) {
    if (data.length < 37 || !data.subarray(0, 32).equals(sha(host))) throw Error("passkey");
    if (!(data[32] & PRESENT) || !(data[32] & VERIFIED)) throw Error("passkey");
  }
  private key(spki: Buffer) {
    const key = createPublicKey({ key: spki, format: "der", type: "spki" });
    const d = key.asymmetricKeyDetails;
    const fine =
      (key.asymmetricKeyType === "ec" && d?.namedCurve === "prime256v1") ||
      (key.asymmetricKeyType === "rsa" && (d?.modulusLength ?? 0) >= 2048);
    if (!fine) throw Error("passkey");
    return key;
  }
  /** Checks a new passkey and returns what to store. */
  register(input: any, origins: string[], now: number) {
    const host = this.asked(bytes(input.client), "webauthn.create", origins, now);
    const data = bytes(input.device),
      id = bytes(input.id, 1400),
      key = bytes(input.key);
    this.device(data, host);
    // After the 37 fixed bytes: a 16-byte model number, then the length and the bytes of the credential's name.
    if (!(data[32] & ATTESTED) || data.length < 55 || !data.subarray(55, 55 + data.readUInt16BE(53)).equals(id))
      throw Error("passkey");
    this.key(key);
    return { id: id.toString("base64url"), key: key.toString("base64url") };
  }
  /** Checks a sign-in against the stored public key. */
  confirm(input: any, stored: string, origins: string[], now: number) {
    const client = bytes(input.client),
      data = bytes(input.device);
    this.device(data, this.asked(client, "webauthn.get", origins, now));
    const signed = Buffer.concat([data, sha(client)]);
    if (!verify("sha256", signed, this.key(bytes(stored)), bytes(input.signature))) throw Error("passkey");
  }
}
