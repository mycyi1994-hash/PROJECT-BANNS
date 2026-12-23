import { call } from "./server";

/** An optional way back into the account: the device's own lock. The key it makes never leaves the device. */
const text = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const raw = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Browsers inside other apps often have none. */
export const canPasskey = () => typeof PublicKeyCredential !== "undefined" && !!navigator.credentials;

/** A challenge for the device to sign. */
export const start = () => call<{ challenge: string }>("passkey/start", {});

export async function addPasskey(challenge: string) {
  const made = (await navigator.credentials.create({
    publicKey: {
      challenge: raw(challenge),
      rp: { id: location.hostname, name: "Banns" },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "Banns", displayName: "Banns" },
      // ES256 everywhere, RS256 for older Windows Hello.
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      attestation: "none",
      timeout: 120_000,
    },
  })) as PublicKeyCredential;
  const r = made.response as AuthenticatorAttestationResponse;
  const key = r.getPublicKey();
  if (!key) throw Error("passkey");
  await call("me/passkey", {
    id: text(made.rawId), key: text(key), client: text(r.clientDataJSON), device: text(r.getAuthenticatorData()),
  });
}

export async function signIn(challenge: string) {
  const got = (await navigator.credentials.get({
    publicKey: { challenge: raw(challenge), rpId: location.hostname, userVerification: "required", timeout: 120_000 },
  })) as PublicKeyCredential;
  const r = got.response as AuthenticatorAssertionResponse;
  return call<{ token: string }>("passkey/login", {
    id: text(got.rawId), client: text(r.clientDataJSON), device: text(r.authenticatorData), signature: text(r.signature),
  });
}
