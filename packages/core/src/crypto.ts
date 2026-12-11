/**
 * Crypto-agile hybrid signatures.
 *
 * Every approval a user gives is signed twice: once with a classical scheme (Ed25519)
 * and once with a NIST post-quantum scheme (ML-DSA, FIPS 204). A verifier requires
 * every algorithm listed in its policy, so a forgery needs to break *both* schemes.
 *
 * The algorithm set is data, not code: migrating (e.g. ML-DSA-65 -> ML-DSA-87, or
 * dropping Ed25519 once quantum attacks are practical) is a policy change, and old
 * receipts stay verifiable because each signature part names its algorithm.
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { ml_dsa65, ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Address } from "viem";
import { type Hex, hexToU8, randomBytes, sha256Hex, u8ToHex } from "./util.js";

export type SigAlg = "ed25519" | "ml-dsa-65" | "ml-dsa-87";
export type PqAlg = Extract<SigAlg, "ml-dsa-65" | "ml-dsa-87">;

interface SignerImpl {
  sign(msg: Uint8Array, secretKey: Uint8Array): Uint8Array;
  verify(sig: Uint8Array, msg: Uint8Array, publicKey: Uint8Array): boolean;
}

const IMPLS: Record<SigAlg, SignerImpl> = {
  ed25519: {
    sign: (m, sk) => ed25519.sign(m, sk),
    verify: (s, m, pk) => ed25519.verify(s, m, pk),
  },
  "ml-dsa-65": {
    sign: (m, sk) => ml_dsa65.sign(m, sk),
    verify: (s, m, pk) => ml_dsa65.verify(s, m, pk),
  },
  "ml-dsa-87": {
    sign: (m, sk) => ml_dsa87.sign(m, sk),
    verify: (s, m, pk) => ml_dsa87.verify(s, m, pk),
  },
};

export interface KeyPart {
  alg: SigAlg;
  publicKey: Hex;
}

/** Public half of an identity: safe to share with agents, friends and verifiers. */
export interface PublicIdentity {
  id: string;
  label: string;
  keys: KeyPart[];
  /** secp256k1 address used for EIP-712 mandates enforced on-chain. */
  evmAddress: Address;
}

/** Full key bundle. Lives only on the device that owns it (user phone / agent enclave). */
export interface KeyBundle {
  identity: PublicIdentity;
  secrets: { alg: SigAlg; secretKey: Uint8Array }[];
  evmPrivateKey: Hex;
}

export interface SignaturePart {
  alg: SigAlg;
  sig: Hex;
}

export interface HybridSignature {
  scheme: "banns-hybrid-v1";
  signer: string;
  /** sha256 of the signed message, so a receipt can be checked against the payload it claims. */
  digest: Hex;
  parts: SignaturePart[];
}

export const DEFAULT_ALGS: SigAlg[] = ["ed25519", "ml-dsa-65"];

export function generateKeyBundle(label: string, algs: SigAlg[] = DEFAULT_ALGS): KeyBundle {
  const keys: KeyPart[] = [];
  const secrets: KeyBundle["secrets"] = [];
  for (const alg of algs) {
    if (alg === "ed25519") {
      const { secretKey, publicKey } = ed25519.keygen();
      keys.push({ alg, publicKey: u8ToHex(publicKey) });
      secrets.push({ alg, secretKey });
    } else {
      const impl = alg === "ml-dsa-65" ? ml_dsa65 : ml_dsa87;
      const { secretKey, publicKey } = impl.keygen(randomBytes(32));
      keys.push({ alg, publicKey: u8ToHex(publicKey) });
      secrets.push({ alg, secretKey });
    }
  }
  const evmPrivateKey = generatePrivateKey();
  const evmAddress = privateKeyToAccount(evmPrivateKey).address;
  const id = `did:banns:${sha256Hex(keys.map((k) => k.publicKey).join("|")).slice(2, 26)}`;
  return { identity: { id, label, keys, evmAddress }, secrets, evmPrivateKey };
}

export function hybridSign(bundle: KeyBundle, message: Uint8Array): HybridSignature {
  const parts: SignaturePart[] = bundle.secrets.map(({ alg, secretKey }) => ({
    alg,
    sig: u8ToHex(IMPLS[alg].sign(message, secretKey)),
  }));
  return {
    scheme: "banns-hybrid-v1",
    signer: bundle.identity.id,
    digest: sha256Hex(message),
    parts,
  };
}

export interface VerifyPolicy {
  /** Every listed algorithm must be present and valid (AND-composition). */
  require: SigAlg[];
}

export const DEFAULT_VERIFY_POLICY: VerifyPolicy = { require: DEFAULT_ALGS };

export interface VerifyResult {
  ok: boolean;
  checked: { alg: SigAlg; ok: boolean; reason?: string }[];
}

export function hybridVerify(
  identity: PublicIdentity,
  message: Uint8Array,
  signature: HybridSignature,
  policy: VerifyPolicy = DEFAULT_VERIFY_POLICY,
): VerifyResult {
  const checked: VerifyResult["checked"] = [];
  if (signature.scheme !== "banns-hybrid-v1" || signature.signer !== identity.id) {
    return { ok: false, checked: [{ alg: "ed25519", ok: false, reason: "wrong scheme or signer" }] };
  }
  if (signature.digest !== sha256Hex(message)) {
    return { ok: false, checked: [{ alg: "ed25519", ok: false, reason: "digest mismatch" }] };
  }
  for (const alg of policy.require) {
    const part = signature.parts.find((p) => p.alg === alg);
    const key = identity.keys.find((k) => k.alg === alg);
    if (!part || !key) {
      checked.push({ alg, ok: false, reason: "missing signature or key" });
      continue;
    }
    let ok = false;
    try {
      ok = IMPLS[alg].verify(hexToU8(part.sig), message, hexToU8(key.publicKey));
    } catch {
      ok = false;
    }
    checked.push({ alg, ok, reason: ok ? undefined : "invalid signature" });
  }
  return { ok: checked.length > 0 && checked.every((c) => c.ok), checked };
}

export function signatureSizeBytes(sig: HybridSignature): number {
  return sig.parts.reduce((n, p) => n + (p.sig.length - 2) / 2, 0);
}
