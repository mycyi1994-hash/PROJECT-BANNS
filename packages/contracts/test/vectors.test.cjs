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
        const raw = e.data ?? e.error?.data ?? e.info?.error?.data;
        const data = typeof raw === "object" && raw !== null ? raw.data : raw;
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

    // ---------------------------------------------------------------- order gate
    const venue = await ethers.deployContract("MockVenue", [token.target]);
    await token.mint(venue.target, U(10_000));
    const ETH = ethers.id("ETH-USD");
    const DOGE = ethers.id("DOGE-USD");
    const rules = (r = {}) => ({ cooldown: 0, maxLeverage: 0, quietStart: 0, quietEnd: 0, maxMargin: "0", dailyLoss: "0", maxSlippageBps: 0, ...r });
    const order = (name, margin, leverage, more = {}) => ({ id: ethers.id(`vector-order-${name}`), venue: venue.target, market: ETH, long: true, margin: U(margin).toString(), leverage, limit: "0", ...more });
    async function open(name, margin, leverage, expected, more = {}, caller = "agent") {
      const o = order(name, margin, leverage, more);
      const got = await ownerOp("openOrder", [o], caller);
      expect(got, `open ${name}`).to.equal(expected);
      return o;
    }
    /** The venue decides what a position is worth; the vault measures the loss from what comes back. */
    async function close(name, worth, expected, caller = "agent") {
      const id = ethers.id(`vector-order-${name}`);
      if (worth !== null) {
        await time.setNextBlockTimestamp(tick());
        await (await venue.settle(id, U(worth))).wait();
      }
      const before = await token.balanceOf(vault.target);
      const got = await ownerOp("closeOrder", [id], caller);
      expect(got, `close ${name}`).to.equal(expected);
      steps[steps.length - 1].returned = ((await token.balanceOf(vault.target)) - before).toString();
    }

    expect(await ownerOp("setMarket", [venue.target, ETH, true], "agent")).to.equal("NotOwner");
    expect(await ownerOp("setVenue", [venue.target, true])).to.equal("ok");
    expect(await ownerOp("setMarket", [venue.target, ETH, true])).to.equal("ok");
    expect(await ownerOp("setRules", [rules({ cooldown: 1800, maxLeverage: 5, maxMargin: U(300).toString(), dailyLoss: U(150).toString() })])).to.equal("ok");
    expect(await ownerOp("setRules", [rules({ quietStart: 1440 })])).to.equal("BadRules");

    await open("o1", 100, 3, "ok");
    await open("o1", 100, 3, "OrderExists");
    await open("big-lev", 100, 10, "OverLeverage");
    await open("zero-lev", 100, 0, "OverLeverage");
    await open("big-margin", 400, 2, "OverMargin");
    await open("doge", 100, 2, "MarketNotAllowed", { market: DOGE });
    await open("elsewhere", 100, 2, "VenueNotAllowed", { venue: stranger.address });
    await open("by-owner", 100, 2, "NotAgent", {}, "owner");

    await close("o1", 40, "ok"); // a loss of 60: the pause starts
    await open("o2", 100, 2, "CooldownActive");
    ts += 1800;
    await open("o2", 100, 2, "ok");
    await close("o2", 0, "ok", "owner"); // a loss of 100: 160 today, over the 150 limit
    ts += 1800;
    await open("o3", 100, 2, "OverDailyLoss");
    ts += 86400;
    await open("o3", 100, 2, "ok");
    await close("o3", null, "NotAgent", "stranger");
    await close("o3", null, "ok");
    await close("o3", null, "OrderNotOpen");

    // Quiet hours that start now; loosening any rule waits a day.
    const minute = Math.floor(((ts + 20) % 86400) / 60);
    const strict = rules({ cooldown: 1800, maxLeverage: 5, maxMargin: U(300).toString(), dailyLoss: U(150).toString(), quietStart: minute, quietEnd: (minute + 120) % 1440 });
    expect(await ownerOp("setRules", [strict])).to.equal("ok");
    await open("o4", 100, 2, "QuietHours");
    expect(await ownerOp("setRules", [rules()])).to.equal("ok"); // queued
    expect(await ownerOp("applyRules", [], "stranger")).to.equal("RulesLocked");
    expect(await ownerOp("cancelRules", [], "agent")).to.equal("NotOwner");
    await open("o4", 100, 2, "QuietHours");
    ts += 86400;
    expect(await ownerOp("applyRules", [], "stranger")).to.equal("ok");
    expect(await ownerOp("applyRules", [], "stranger")).to.equal("NoPendingRules");
    await open("o4", 100, 9, "ok");
    await close("o4", 130, "ok");

    // The margin cap covers every open order together, and only so many can be open at once.
    expect(await ownerOp("setRules", [rules({ maxMargin: U(300).toString() })])).to.equal("ok");
    await open("t1", 200, 1, "ok");
    await open("t2", 101, 1, "OverMargin");
    await open("t2", 100, 1, "ok");
    await close("t1", 200, "ok");
    await close("t2", 100, "ok");
    for (let i = 0; i < 5; i++) await open(`n${i}`, 1, 1, "ok");
    await open("n5", 1, 1, "TooManyOrders");
    for (let i = 0; i < 5; i++) await close(`n${i}`, 1, "ok");

    // The owner closes only at a price they accept, and writes off what the venue cannot close.
    async function closeAtLeast(name, worth, min, expected) {
      const id = ethers.id(`vector-order-${name}`);
      await time.setNextBlockTimestamp(tick());
      await (await venue.settle(id, U(worth))).wait();
      const before = await token.balanceOf(vault.target);
      const got = await ownerOp("closeOrderAtLeast", [id, U(min).toString()]);
      expect(got, `closeAtLeast ${name}`).to.equal(expected);
      // What the venue would have sent back, whether or not the vault took it.
      steps[steps.length - 1].returned = got === "ok" ? ((await token.balanceOf(vault.target)) - before).toString() : U(worth).toString();
    }
    await open("m1", 100, 1, "ok");
    await closeAtLeast("m1", 40, 90, "ReturnedTooLittle");
    await closeAtLeast("m1", 40, 40, "ok");
    await open("w1", 100, 1, "ok");
    expect(await ownerOp("writeOff", [ethers.id("vector-order-w1")], "agent")).to.equal("NotOwner");
    expect(await ownerOp("writeOff", [ethers.id("vector-order-w1")])).to.equal("ok");
    expect(await ownerOp("writeOff", [ethers.id("vector-order-w1")])).to.equal("OrderNotOpen");

    // ---------------------------------------------------------------- attempt
    async function viaAttempt(inner, args, expected, caller = "agent") {
      const t = tick();
      await time.setNextBlockTimestamp(t);
      const data = vault.interface.encodeFunctionData(inner, args);
      let got;
      try {
        const receipt = await (await vault.connect(signers[caller]).attempt(data)).wait();
        const refused = receipt.logs.map((l) => vault.interface.parseLog(l)).find((l) => l?.name === "Refused");
        got = refused ? `refused:${vault.interface.getError(refused.args.reason).name}` : "ok";
      } catch (e) {
        const raw = e.data ?? e.info?.error?.data;
        got = vault.interface.parseError(typeof raw === "object" && raw !== null ? raw.data : raw).name;
      }
      expect(got, `attempt ${inner}`).to.equal(expected);
      steps.push({ op: "attempt", caller, inner, args, ts: t, expect: got });
    }
    await viaAttempt("spendAutonomous", [stranger.address, U(1).toString(), ethers.ZeroHash], "refused:PayeeNotAllowed");
    await viaAttempt("setPolicy", [ethers.MaxUint256.toString(), ethers.MaxUint256.toString()], "refused:NotOwner");
    await viaAttempt("openOrder", [order("via-attempt", 100, 0)], "refused:OverLeverage");
    await viaAttempt("spendAutonomous", [cafe.address, U(1).toString(), ethers.ZeroHash], "ok");
    await viaAttempt("spendAutonomous", [cafe.address, U(1).toString(), ethers.ZeroHash], "NotAgent", "owner");

    // ---------------------------------------------------------------- withdrawal delay
    expect(await ownerOp("setWithdrawDelay", [31 * 86400])).to.equal("BadDelay");
    expect(await ownerOp("setWithdrawDelay", [2 * 86400])).to.equal("ok");
    expect(await ownerOp("withdraw", [stranger.address, U(10).toString()])).to.equal("WithdrawNotRequested");
    expect(await ownerOp("requestWithdraw", [stranger.address, U(10).toString()])).to.equal("ok");
    expect(await ownerOp("withdraw", [stranger.address, U(10).toString()])).to.equal("WithdrawLocked");
    expect(await ownerOp("withdraw", [stranger.address, U(11).toString()])).to.equal("WithdrawNotRequested");
    const g = bann(merchant.address, 10, { until: 7 * 86400 });
    const gSig = await owner.signTypedData(domain, TYPES, g);
    await withBann(g, gSig, 10, "WithdrawLocked");
    const gArgs = [{ ...g, maxAmount: g.maxAmount.toString(), validAfter: String(g.validAfter), validUntil: String(g.validUntil) }, gSig];
    expect(await ownerOp("announceBann", gArgs, "stranger")).to.equal("ok");
    await withBann(g, gSig, 10, "WithdrawLocked");
    expect(await ownerOp("setPolicy", limits(200, 400))).to.equal("ok"); // queued for the delay, not a day
    const venue2 = await ethers.deployContract("MockVenue", [token.target]);
    expect(await ownerOp("setVenue", [venue2.target, true])).to.equal("ok");
    expect(await ownerOp("setMarket", [venue2.target, ETH, true])).to.equal("ok");
    // A new market, a new agent key and looser rules all wait for the delay too.
    expect(await ownerOp("setMarket", [venue.target, DOGE, true])).to.equal("ok");
    expect(await ownerOp("setAgent", [stranger.address])).to.equal("ok"); // queued
    expect(await ownerOp("setRules", [rules()])).to.equal("ok"); // queued
    ts += 86400 + 60;
    expect(await ownerOp("applyPolicy", [], "stranger")).to.equal("PolicyLocked");
    expect(await ownerOp("applyRules", [], "stranger")).to.equal("RulesLocked");
    expect(await ownerOp("applyAgent", [], "stranger")).to.equal("AgentLocked");
    await open("new-venue", 100, 2, "VenueNotAllowed", { venue: venue2.target });
    await open("doge-early", 1, 1, "MarketNotAllowed", { market: DOGE });
    ts += 86400;
    expect(await ownerOp("applyRules", [], "stranger")).to.equal("ok");
    expect(await ownerOp("cancelAgent", [], "stranger")).to.equal("NotOwner");
    expect(await ownerOp("cancelAgent", [])).to.equal("ok");
    expect(await ownerOp("applyAgent", [], "stranger")).to.equal("NoPendingAgent");
    await open("doge-late", 1, 1, "ok", { market: DOGE });
    await close("doge-late", 1, "ok");
    expect(await ownerOp("withdraw", [stranger.address, U(10).toString()])).to.equal("ok");
    await withBann(g, gSig, 10, "ok");
    expect(await ownerOp("applyPolicy", [], "stranger")).to.equal("ok");
    expect(await ownerOp("setWithdrawDelay", [0])).to.equal("ok"); // queued
    expect(await ownerOp("applyWithdrawDelay", [], "stranger")).to.equal("DelayLocked");
    ts += 2 * 86400;
    expect(await ownerOp("applyWithdrawDelay", [], "stranger")).to.equal("ok");
    expect(await ownerOp("cancelWithdraw", [])).to.equal("WithdrawNotRequested");
    expect(await ownerOp("withdraw", [stranger.address, U(5).toString()])).to.equal("ok");

    // A mixed change applies its stricter half at once: a margin cap now, a lower leverage cap now
    // while the higher margin cap waits, and a lower per-payment limit beside a higher daily one.
    expect(await ownerOp("setRules", [rules({ maxMargin: U(200).toString() })])).to.equal("ok");
    expect(await ownerOp("setRules", [rules({ maxMargin: U(500).toString(), maxLeverage: 2 })])).to.equal("ok");
    await open("mix-leverage", 10, 3, "OverLeverage");
    await open("mix-margin", 300, 1, "OverMargin");
    expect(await ownerOp("setPolicy", [U(2).toString(), U(100000).toString()])).to.equal("ok");
    await autonomous("agent", cafe.address, 3, "OverTxLimit");
    // Handing the vault over (here to the same key) drops both queued changes.
    expect(await ownerOp("setOwner", [owner.address], "stranger")).to.equal("NotOwner");
    expect(await ownerOp("setOwner", [owner.address])).to.equal("ok");
    ts += 2 * 86400;
    expect(await ownerOp("applyRules", [], "stranger")).to.equal("NoPendingRules");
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
      refusals: Number(await vault.refusals()),
      steps,
    };
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(vectors, null, 2) + "\n");
  });
});
