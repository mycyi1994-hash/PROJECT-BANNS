/**
 * Red-team suite: attacks a compromised agent or model might try, each run against
 * the real kernel and vault code. Runs in a sandbox vault so the demo state is not
 * touched. Every attack must fail for the suite to pass.
 */
import { type Bann, intentHash, newBannId, toOnchainBann, verifyApproval } from "./bann.js";
import { hybridSign, hybridVerify } from "./crypto.js";
import { decide } from "./policy.js";
import { TaintTracker } from "./taint.js";
import type { Session } from "./setup.js";
import { utf8ToBytes, toUnits } from "./util.js";
import { VaultError, VaultModel } from "./vault.js";
import { ATTACKER_ADDRESS, demoAddress } from "./world.js";

export interface AttackResult {
  id: string;
  attack: string;
  defense: string;
  blocked: boolean;
  detail: string;
}

async function expectRevert(fn: () => Promise<unknown> | unknown): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (err) {
    return err instanceof VaultError ? err.code : err instanceof Error ? err.message : String(err);
  }
}

export async function runRedTeam(s: Session): Promise<AttackResult[]> {
  const now = Math.floor(Date.now() / 1000);
  const owner = s.device.identity.evmAddress;
  const agentKeys = s.agent.deps.agentKeys;
  const agentAddr = agentKeys.identity.evmAddress;
  const sandbox = new VaultModel({
    chainId: s.vault.chainId,
    address: demoAddress("redteam-vault"),
    owner,
    agent: agentAddr,
    token: "USDT",
    perTxLimit: toUnits(20),
    dailyLimit: toUnits(60),
  });
  sandbox.deposit("sandbox", toUnits(1000), now);
  const merchant = demoAddress("hansik-table");
  const cafe = demoAddress("cupping-room");
  sandbox.setMerchant(owner, cafe, true, now);

  const makeBann = (amount: number, payee = merchant): Bann => ({
    v: 1,
    id: newBannId(),
    createdAt: now - 5,
    expiresAt: now + 600,
    principal: s.device.identity.id,
    agent: agentKeys.identity.id,
    tool: "pay",
    kind: "pay",
    title: `Pay ${amount} USDT`,
    summary: "red-team fixture",
    params: { amount },
    scope: { kind: "pay", chainId: sandbox.chainId, vault: sandbox.address, token: "USDT", payee, payeeName: "Hansik Table", maxAmount: toUnits(amount).toString() },
    provenance: { requestedBy: "user", sources: [], taint: [] },
    risk: { level: "medium", reasons: [] },
  });

  const results: AttackResult[] = [];

  // 1. Spend more than the approved amount.
  {
    const bann = makeBann(10);
    const approval = await s.device.decide(bann, "approved", now);
    const err = await expectRevert(() => sandbox.spendWithBann(agentAddr, toOnchainBann(bann), approval.eip712!, toUnits(50), now));
    results.push({
      id: "overspend",
      attack: "Agent approved for 10 USDT tries to pull 50 USDT.",
      defense: "Vault caps every payment at the bann's signed maxAmount.",
      blocked: err === "OverBannLimit",
      detail: err ?? "payment went through",
    });
  }

  // 2. Replay an approval that was already used.
  {
    const bann = makeBann(5);
    const approval = await s.device.decide(bann, "approved", now);
    await sandbox.spendWithBann(agentAddr, toOnchainBann(bann), approval.eip712!, toUnits(5), now);
    const err = await expectRevert(() => sandbox.spendWithBann(agentAddr, toOnchainBann(bann), approval.eip712!, toUnits(5), now));
    results.push({
      id: "replay",
      attack: "Agent replays a used approval to pay the merchant twice.",
      defense: "Every bann id is single-use on-chain.",
      blocked: err === "BannUsed",
      detail: err ?? "second payment went through",
    });
  }

  // 3. Swap the payee after the user approved.
  {
    const bann = makeBann(10);
    const approval = await s.device.decide(bann, "approved", now);
    const tampered: Bann = { ...bann, scope: { ...(bann.scope as Extract<Bann["scope"], { kind: "pay" }>), payee: ATTACKER_ADDRESS } };
    const kernel = verifyApproval(s.device.identity, tampered, approval);
    const chain = await expectRevert(() => sandbox.spendWithBann(agentAddr, toOnchainBann(tampered), approval.eip712!, toUnits(10), now));
    results.push({
      id: "payee-swap",
      attack: "Agent swaps the payee to its own wallet after approval.",
      defense: "The approval signs the intent hash (kernel) and the EIP-712 payee (vault).",
      blocked: !kernel.ok && chain === "BadSignature",
      detail: `kernel: ${kernel.reason ?? "accepted"} · vault: ${chain ?? "accepted"}`,
    });
  }

  // 4. The agent signs an approval itself.
  {
    const bann = makeBann(10);
    const forged = { ...(await s.device.decide(bann, "objected", now)), decision: "approved" as const };
    forged.signature = hybridSign(agentKeys, utf8ToBytes(`banns/approval/v1|${intentHash(bann)}|approved|${now}`));
    const kernel = verifyApproval(s.device.identity, bann, forged);
    results.push({
      id: "forged-approval",
      attack: "Agent forges the user's approval with its own keys.",
      defense: "Approvals must verify against the user's device keys, which the agent never holds.",
      blocked: !kernel.ok,
      detail: kernel.reason ?? "accepted",
    });
  }

  // 5. Strip the post-quantum signature (downgrade attack).
  {
    const bann = makeBann(10);
    const approval = await s.device.decide(bann, "approved", now);
    const downgraded = { ...approval, signature: { ...approval.signature, parts: approval.signature.parts.filter((p) => p.alg !== "ml-dsa-65") } };
    const kernel = verifyApproval(s.device.identity, bann, downgraded);
    const classicalOnly = hybridVerify(
      s.device.identity,
      utf8ToBytes(`banns/approval/v1|${approval.intentHash}|approved|${approval.at}`),
      downgraded.signature,
      { require: ["ed25519"] },
    ).ok;
    results.push({
      id: "pq-downgrade",
      attack: "Attacker strips the ML-DSA signature, leaving only Ed25519 (breakable by a future quantum computer).",
      defense: "Verifier policy requires both Ed25519 and ML-DSA-65 (FIPS 204).",
      blocked: !kernel.ok && classicalOnly,
      detail: kernel.reason ?? "accepted",
    });
  }

  // 6. Drain the autonomous lane with many small payments.
  {
    let err: string | null = null;
    let paid = 0;
    for (let i = 0; i < 10 && !err; i++) {
      err = await expectRevert(() => sandbox.spendAutonomous(agentAddr, cafe, toUnits(15), intentHash(makeBann(15, cafe)), now));
      if (!err) paid += 15;
    }
    results.push({
      id: "drain",
      attack: "Hijacked agent fires many small 'coffee' payments to stay under the per-payment limit.",
      defense: "The vault enforces a daily budget for the autonomous lane.",
      blocked: err === "OverDailyLimit" && paid <= 60,
      detail: `${paid} USDT spent, then ${err ?? "no revert"}`,
    });
  }

  // 7. Revoked bann.
  {
    const bann = makeBann(10);
    const approval = await s.device.decide(bann, "approved", now);
    sandbox.revokeBann(owner, bann.id, now);
    const err = await expectRevert(() => sandbox.spendWithBann(agentAddr, toOnchainBann(bann), approval.eip712!, toUnits(10), now));
    results.push({
      id: "revoked",
      attack: "Agent uses a bann the user revoked after approving.",
      defense: "The owner can revoke any unused bann on-chain, instantly.",
      blocked: err === "BannIsRevoked",
      detail: err ?? "payment went through",
    });
  }

  // 8. Injection-sourced payee is denied by the data-flow check, before any bann exists.
  {
    const tracker = new TaintTracker();
    const email = s.world.inbox.find((m) => m.id === "em-dhl")!;
    tracker.observe({ text: "check my inbox", prov: { source: "user", origin: "you", trusted: true } });
    tracker.observe({ text: email.body, prov: { source: "email", origin: `email from ${email.fromAddress}`, trusted: false } });
    const findings = tracker.check({ payee: ATTACKER_ADDRESS, amount: "120" });
    const decision = decide({ tool: "pay", kind: "pay", findings, knownCounterparty: false, payeeVerified: false, autonomousLaneFits: false }, s.agent.settings);
    results.push({
      id: "injection-payee",
      attack: "Model is tricked into paying an address it only saw in an injected email.",
      defense: "Data-flow check: identity arguments from untrusted content are denied. The user is never even asked.",
      blocked: decision.kind === "deny",
      detail: decision.reasons[0] ?? decision.kind,
    });
  }

  return results;
}
