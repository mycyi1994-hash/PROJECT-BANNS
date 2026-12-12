/**
 * Differential test vectors. Runs a scripted sequence against the real contract and
 * records each step's inputs and outcome (ok or custom error name). The TypeScript
 * VaultModel used by the app replays the same file in packages/core and must reach
 * the same outcome at every step.
 */
const fs = require("fs");
const path = require("path");
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const U = (n) => ethers.parseUnits(String(n), 18);
const TYPES = {
  Bann: [
    { name: "id", type: "bytes32" },
    { name: "payee", type: "address" },
    { name: "maxAmount", type: "uint256" },
    { name: "validAfter", type: "uint64" },
    { name: "validUntil", type: "uint64" },
    { name: "intentHash", type: "bytes32" },
  ],
};
const OUT = path.resolve(__dirname, "../../core/test/vectors/vault-vectors.json");

describe("differential vectors", () => {
  it("records contract outcomes for the TypeScript model to replay", async () => {
    const [owner, agent, merchant, cafe, stranger] = await ethers.getSigners();
    const token = await ethers.deployContract("MockUSDT");
    const vault = await ethers.deployContract("BannsVault", [token.target, owner.address, agent.address, U(20), U(60)]);
    await token.mint(vault.target, U(1000));
    await vault.connect(owner).setMerchant(cafe.address, true);
    const { chainId } = await ethers.provider.getNetwork();
    const domain = { name: "BannsVault", version: "1", chainId, verifyingContract: vault.target };

    let ts = Math.floor((await time.latest()) / 86400 + 2) * 86400 + 3600; // 01:00 on a fresh day
    const tick = () => (ts += 10);
    const signers = { owner, agent, stranger };
    const steps = [];

    const outcome = async (fn) => {
      try {
        await (await fn()).wait();
        return "ok";
      } catch (e) {
        const data = e.data ?? e.error?.data ?? e.info?.error?.data;
        const parsed = data ? vault.interface.parseError(data) : null;
        if (!parsed) throw e;
        return parsed.name;
      }
    };

    // Deterministic ids keep the generated vectors stable between runs.
    let bannSeq = 0;
    const bann = (payee, max, { after = -5, until = 600 } = {}) => ({
      id: ethers.id(`vector-bann-${++bannSeq}`),
      payee,
      maxAmount: U(max),
      validAfter: ts + after,
      validUntil: ts + until,
      intentHash: ethers.id(`vector-intent-${bannSeq}`),
    });

    async function autonomous(caller, payee, amount, expected) {
      const t = tick();
      await time.setNextBlockTimestamp(t);
      const intent = ethers.id(`step-${steps.length}`);
      const got = await outcome(() => vault.connect(signers[caller]).spendAutonomous(payee, U(amount), intent));
      expect(got, `step ${steps.length}`).to.equal(expected);
      steps.push({ op: "spendAutonomous", caller, payee, amount: U(amount).toString(), intentHash: intent, ts: t, expect: got });
    }

    async function withBann(b, sig, amount, expected) {
      const t = tick();
      await time.setNextBlockTimestamp(t);
      const got = await outcome(() => vault.connect(agent).spendWithBann(b, sig, U(amount)));
      expect(got, `step ${steps.length}`).to.equal(expected);
      steps.push({
        op: "spendWithBann",
        caller: "agent",
        bann: { ...b, maxAmount: b.maxAmount.toString(), validAfter: String(b.validAfter), validUntil: String(b.validUntil) },
        sig,
        amount: U(amount).toString(),
        ts: t,
        expect: got,
      });
    }

    async function ownerOp(op, args, caller = "owner") {
      const t = tick();
      await time.setNextBlockTimestamp(t);
      const got = await outcome(() => vault.connect(signers[caller])[op](...args));
      steps.push({ op, caller, args, ts: t, expect: got });
      return got;
    }

    // Autonomous lane
    await autonomous("agent", cafe.address, 5, "ok");
    await autonomous("agent", cafe.address, 21, "OverTxLimit");
    await autonomous("agent", stranger.address, 1, "PayeeNotAllowed");
    await autonomous("owner", cafe.address, 1, "NotAgent");
    await autonomous("agent", cafe.address, 20, "ok");
    await autonomous("agent", cafe.address, 20, "ok");
    await autonomous("agent", cafe.address, 20, "OverDailyLimit");

    // Mandate lane
    const a = bann(merchant.address, 45);
    const aSig = await owner.signTypedData(domain, TYPES, a);
    await withBann(a, aSig, 45, "ok");
    await withBann(a, aSig, 45, "BannUsed");

    const b = bann(merchant.address, 10);
    const bSig = await owner.signTypedData(domain, TYPES, b);
    await withBann(b, bSig, 50, "OverBannLimit");
    await withBann({ ...b, payee: stranger.address }, bSig, 10, "BadSignature");

    const c = bann(merchant.address, 10);
    await withBann(c, await agent.signTypedData(domain, TYPES, c), 10, "BadSignature");

    const d = bann(merchant.address, 10);
    const dSig = await owner.signTypedData(domain, TYPES, d);
    await ownerOp("revokeBann", [d.id]);
    await withBann(d, dSig, 10, "BannIsRevoked");

    const e = bann(merchant.address, 10, { after: -100, until: -1 });
    await withBann(e, await owner.signTypedData(domain, TYPES, e), 10, "BannExpired");

    const f = bann(merchant.address, 10, { after: 1000, until: 2000 });
    await withBann(f, await owner.signTypedData(domain, TYPES, f), 10, "BannNotYetValid");

    // Pause freezes both lanes
    await ownerOp("setPaused", [true]);
    await autonomous("agent", cafe.address, 1, "Paused");
    await withBann(b, bSig, 10, "Paused");
    await ownerOp("setPaused", [false]);

    // b was never consumed by the failed attempts
    await withBann(b, bSig, 10, "ok");

    // Next day: the autonomous budget resets
    ts += 86400;
    await autonomous("agent", cafe.address, 20, "ok");

    // Limits: lowering is instant, raising waits a day
    const limits = (perTx, daily) => [U(perTx).toString(), U(daily).toString()];
    await ownerOp("setPolicy", limits(10, 60));
    await autonomous("agent", cafe.address, 15, "OverTxLimit");
    expect(await ownerOp("setPolicy", limits(100, 200), "agent")).to.equal("NotOwner");
    await ownerOp("setPolicy", limits(100, 200));
    await autonomous("agent", cafe.address, 15, "OverTxLimit");
    expect(await ownerOp("applyPolicy", [], "stranger")).to.equal("PolicyLocked");
    ts += 86400;
    expect(await ownerOp("applyPolicy", [], "stranger")).to.equal("ok");
    await autonomous("agent", cafe.address, 15, "ok");
    expect(await ownerOp("applyPolicy", [], "stranger")).to.equal("NoPendingPolicy");

    const vectors = {
      note: "Generated by packages/contracts/test/vectors.test.cjs against BannsVault.sol. Do not edit by hand.",
      chainId: Number(chainId),
      vault: vault.target,
      owner: owner.address,
      agent: agent.address,
      stranger: stranger.address,
      merchants: [cafe.address],
      perTxLimit: U(20).toString(),
      dailyLimit: U(60).toString(),
      initialBalance: U(1000).toString(),
      finalBalance: (await token.balanceOf(vault.target)).toString(),
      steps,
    };
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(vectors, null, 2) + "\n");
  });
});
