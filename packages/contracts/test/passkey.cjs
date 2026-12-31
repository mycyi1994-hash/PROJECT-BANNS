// What a passkey (WebAuthn, P-256) produces, made in Node for tests: the same bytes a phone's
// authenticator returns from navigator.credentials.get.
const crypto = require("node:crypto");

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const hex = (b) => "0x" + Buffer.from(b).toString("hex");
const b64url = (b) => Buffer.from(b).toString("base64url");

/** A passkey: its public key as the contract stores it, and a signer. */
function makePasskey() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  return {
    qx: hex(Buffer.from(jwk.x, "base64url")),
    qy: hex(Buffer.from(jwk.y, "base64url")),
    sign: (data) => crypto.sign("sha256", data, { key: privateKey, dsaEncoding: "ieee-p1363" }),
  };
}

/** The P-256 signature as the contract wants it: r and s, with s in the lower half. */
function rs(raw) {
  const r = BigInt(hex(raw.subarray(0, 32)));
  let s = BigInt(hex(raw.subarray(32, 64)));
  if (s > N / 2n) s = N - s;
  const word = (v) => "0x" + v.toString(16).padStart(64, "0");
  return { r: word(r), s: word(s) };
}

/** DER (what browsers return) to raw r||s. */
function derToRaw(der) {
  const b = Buffer.from(der);
  let i = 2;
  const take = () => {
    if (b[i] !== 0x02) throw new Error("bad DER");
    const len = b[i + 1];
    const v = b.subarray(i + 2, i + 2 + len);
    i += 2 + len;
    const t = v[0] === 0 ? v.subarray(1) : v;
    return Buffer.concat([Buffer.alloc(32 - t.length), t]);
  };
  return Buffer.concat([take(), take()]);
}

/** Turn an assertion (authenticatorData, clientDataJSON, raw signature) into the contract's WebAuthnAuth. */
function toAuth(authenticatorData, clientDataJSON, rawSig) {
  const json = Buffer.from(clientDataJSON).toString("utf8");
  return {
    ...rs(Buffer.from(rawSig)),
    challengeIndex: json.indexOf('"challenge":"'),
    typeIndex: json.indexOf('"type":"'),
    authenticatorData: hex(authenticatorData),
    clientDataJSON: json,
  };
}

/** Sign `challenge` (bytes32 hex) the way an authenticator does. `flags` 0x05 is user present and verified. */
function assert(passkey, challenge, { flags = 0x05, rpId = "localhost", origin = "http://localhost" } = {}) {
  const authenticatorData = Buffer.concat([crypto.createHash("sha256").update(rpId).digest(), Buffer.from([flags]), Buffer.from([0, 0, 0, 1])]);
  const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: b64url(Buffer.from(challenge.slice(2), "hex")), origin, crossOrigin: false }));
  const digest = Buffer.concat([authenticatorData, crypto.createHash("sha256").update(clientDataJSON).digest()]);
  return toAuth(authenticatorData, clientDataJSON, passkey.sign(digest));
}

module.exports = { makePasskey, assert, toAuth, derToRaw };
