const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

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

async function deploy() {
  const [owner, agent, merchant, cafe, stranger, attacker] = await ethers.getSigners();
  const token = await ethers.deployContract("MockUSDT");
  const vault = await ethers.deployContract("BannsVault", [token.target, owner.address, agent.address, U(20), U(60)]);
  await token.mint(vault.target, U(1000));
  await vault.connect(owner).setMerchant(cafe.address, true);
  const { chainId } = await ethers.provider.getNetwork();
  const domain = { name: "BannsVault", version: "1", chainId, verifyingContract: vault.target };
  return { owner, agent, merchant, cafe, stranger, attacker, token, vault, domain };
}

async function makeBann({ payee, max, ttl = 600, delay = 0 }) {
  const now = await time.latest();
  return {
    id: ethers.hexlify(ethers.randomBytes(32)),
    payee,
    maxAmount: U(max),
    validAfter: now + delay,
    validUntil: now + ttl,
    intentHash: ethers.keccak256(ethers.toUtf8Bytes(`intent:${payee}:${max}`)),
  };
}

describe("BannsVault", () => {
  describe("autonomous lane", () => {
    it("pays an allowlisted merchant within limits", async () => {
      const { vault, agent, cafe, token } = await loadFixture(deploy);
      const intent = ethers.id("coffee");
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(5), intent))
        .to.emit(vault, "AutonomousSpend")
        .withArgs(cafe.address, U(5), intent);
      expect(await token.balanceOf(cafe.address)).to.equal(U(5));
      expect(await vault.remainingToday()).to.equal(U(55));
    });

    it("rejects non-agent callers, unknown payees and oversized payments", async () => {
      const { vault, agent, owner, cafe, attacker } = await loadFixture(deploy);
      await expect(vault.connect(owner).spendAutonomous(cafe.address, U(1), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "NotAgent");
      await expect(vault.connect(agent).spendAutonomous(attacker.address, U(1), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "PayeeNotAllowed");
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(21), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "OverTxLimit");
    });

    it("enforces the daily budget and resets it the next day", async () => {
      const { vault, agent, cafe } = await loadFixture(deploy);
      for (let i = 0; i < 4; i++) await vault.connect(agent).spendAutonomous(cafe.address, U(15), ethers.ZeroHash);
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(1), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "OverDailyLimit");
      await time.increase(24 * 60 * 60);
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(15), ethers.ZeroHash)).to.emit(vault, "AutonomousSpend");
    });
  });

  describe("mandate lane (banns)", () => {
    it("executes an owner-signed bann exactly once", async () => {
      const { vault, agent, owner, merchant, token, domain } = await loadFixture(deploy);
      const bann = await makeBann({ payee: merchant.address, max: 45 });
      const sig = await owner.signTypedData(domain, TYPES, bann);
      await expect(vault.connect(agent).spendWithBann(bann, sig, U(45)))
        .to.emit(vault, "BannExecuted")
        .withArgs(bann.id, merchant.address, U(45), bann.intentHash);
      expect(await token.balanceOf(merchant.address)).to.equal(U(45));
      await expect(vault.connect(agent).spendWithBann(bann, sig, U(45))).to.be.revertedWithCustomError(vault, "BannUsed");
    });

    it("caps the amount at maxAmount", async () => {
      const { vault, agent, owner, merchant, domain } = await loadFixture(deploy);
      const bann = await makeBann({ payee: merchant.address, max: 10 });
      const sig = await owner.signTypedData(domain, TYPES, bann);
      await expect(vault.connect(agent).spendWithBann(bann, sig, U(50))).to.be.revertedWithCustomError(vault, "OverBannLimit");
    });

    it("rejects a payee swapped after signing, and signatures from anyone but the owner", async () => {
      const { vault, agent, owner, stranger, merchant, attacker, domain } = await loadFixture(deploy);
      const bann = await makeBann({ payee: merchant.address, max: 10 });
      const sig = await owner.signTypedData(domain, TYPES, bann);
      await expect(vault.connect(agent).spendWithBann({ ...bann, payee: attacker.address }, sig, U(10))).to.be.revertedWithCustomError(vault, "BadSignature");
      const agentSig = await agent.signTypedData(domain, TYPES, bann);
      await expect(vault.connect(agent).spendWithBann(bann, agentSig, U(10))).to.be.revertedWithCustomError(vault, "BadSignature");
      const strangerSig = await stranger.signTypedData(domain, TYPES, bann);
      await expect(vault.connect(agent).spendWithBann(bann, strangerSig, U(10))).to.be.revertedWithCustomError(vault, "BadSignature");
    });

    it("binds the signature to this vault and chain (domain separation)", async () => {
      const { vault, agent, owner, merchant, domain } = await loadFixture(deploy);
      const bann = await makeBann({ payee: merchant.address, max: 10 });
      const otherVault = await owner.signTypedData({ ...domain, verifyingContract: merchant.address }, TYPES, bann);
      await expect(vault.connect(agent).spendWithBann(bann, otherVault, U(10))).to.be.revertedWithCustomError(vault, "BadSignature");
      const otherChain = await owner.signTypedData({ ...domain, chainId: 56 }, TYPES, bann);
      await expect(vault.connect(agent).spendWithBann(bann, otherChain, U(10))).to.be.revertedWithCustomError(vault, "BadSignature");
    });

    it("respects the time window and revocation", async () => {
      const { vault, agent, owner, merchant, domain } = await loadFixture(deploy);
      const early = await makeBann({ payee: merchant.address, max: 10, delay: 3600, ttl: 7200 });
      await expect(vault.connect(agent).spendWithBann(early, await owner.signTypedData(domain, TYPES, early), U(10))).to.be.revertedWithCustomError(vault, "BannNotYetValid");

      const short = await makeBann({ payee: merchant.address, max: 10, ttl: 60 });
      const shortSig = await owner.signTypedData(domain, TYPES, short);
      await time.increase(120);
      await expect(vault.connect(agent).spendWithBann(short, shortSig, U(10))).to.be.revertedWithCustomError(vault, "BannExpired");

      const r = await makeBann({ payee: merchant.address, max: 10 });
      const rSig = await owner.signTypedData(domain, TYPES, r);
      await expect(vault.connect(owner).revokeBann(r.id)).to.emit(vault, "BannRevoked").withArgs(r.id);
      await expect(vault.connect(agent).spendWithBann(r, rSig, U(10))).to.be.revertedWithCustomError(vault, "BannIsRevoked");
    });

    it("accepts approvals from an ERC-1271 smart-account owner (passkey wallets)", async () => {
      const [, agent, merchant, , , , deviceKey] = await ethers.getSigners();
      const token = await ethers.deployContract("MockUSDT");
      const account = await ethers.deployContract("MockSmartAccount", [deviceKey.address]);
      const vault = await ethers.deployContract("BannsVault", [token.target, account.target, agent.address, U(20), U(60)]);
      await token.mint(vault.target, U(100));
      const { chainId } = await ethers.provider.getNetwork();
      const domain = { name: "BannsVault", version: "1", chainId, verifyingContract: vault.target };
      const bann = await makeBann({ payee: merchant.address, max: 30 });
      const sig = await deviceKey.signTypedData(domain, TYPES, bann);
      await expect(vault.connect(agent).spendWithBann(bann, sig, U(30))).to.emit(vault, "BannExecuted");
    });
  });

  describe("order gate (trading rules)", () => {
    const OFF = { cooldown: 0, maxLeverage: 0, quietStart: 0, quietEnd: 0, maxMargin: 0, dailyLoss: 0, maxSlippageBps: 0 };
    const rules = (r) => ({ ...OFF, ...r });
    const oid = (name) => ethers.id(`order:${name}`);
    const DAY = 24 * 60 * 60;
    const ETH = ethers.id("ETH-USD");

    async function withVenue() {
      const f = await deploy();
      const venue = await ethers.deployContract("MockVenue", [f.token.target]);
      await f.token.mint(venue.target, U(1000));
      await f.vault.connect(f.owner).setVenue(venue.target, true);
      await f.vault.connect(f.owner).setMarket(venue.target, ETH, true);
      const order = (name, margin, leverage, more = {}) => ({ id: oid(name), venue: venue.target, market: ETH, long: true, margin: U(margin), leverage, limit: 0, ...more });
      const open = (name, margin, leverage, more) => f.vault.connect(f.agent).openOrder(order(name, margin, leverage, more));
      /** Close an order after the market left it worth `worth`. */
      const close = async (name, worth) => {
        await venue.settle(oid(name), U(worth));
        return f.vault.connect(f.agent).closeOrder(oid(name));
      };
      return { ...f, venue, order, open, close };
    }

    it("opens only for the agent, at an allowlisted venue, once per id", async () => {
      const { vault, owner, agent, attacker, venue, token, order, open } = await loadFixture(withVenue);
      await expect(open("a", 100, 3)).to.emit(vault, "OrderOpened").withArgs(oid("a"), venue.target, ETH, true, U(100), 3);
      expect(await token.balanceOf(venue.target)).to.equal(U(1100));
      expect(await token.allowance(vault.target, venue.target)).to.equal(0);
      await expect(open("a", 100, 3)).to.be.revertedWithCustomError(vault, "OrderExists");
      await expect(vault.connect(owner).openOrder(order("b", 1, 1))).to.be.revertedWithCustomError(vault, "NotAgent");
      await expect(open("b", 1, 1, { venue: attacker.address })).to.be.revertedWithCustomError(vault, "VenueNotAllowed");
      await expect(vault.connect(agent).setVenue(attacker.address, true)).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(open("c", 5000, 1)).to.be.revertedWithCustomError(vault, "InsufficientBalance");
    });

    it("takes orders only in allowlisted markets, and hands the venue nothing but typed fields", async () => {
      const { vault, owner, agent, venue, open } = await loadFixture(withVenue);
      const DOGE = ethers.id("DOGE-USD");
      await expect(open("a", 100, 3, { market: DOGE })).to.be.revertedWithCustomError(vault, "MarketNotAllowed");
      await expect(vault.connect(agent).setMarket(venue.target, DOGE, true)).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(owner).setMarket(venue.target, DOGE, true)).to.emit(vault, "MarketSet").withArgs(venue.target, DOGE, true, anyValue);

      await open("a", 100, 3, { market: DOGE, long: false, limit: 1234 });
      const p = await venue.positions(oid("a"));
      expect([p.vault, p.market, p.long, p.margin, p.leverage, p.limit]).to.deep.equal([vault.target, DOGE, false, U(100), 3n, 1234n]);

      // A market is allowlisted per venue, and can be taken away again.
      await vault.connect(owner).setMarket(venue.target, DOGE, false);
      await expect(open("b", 100, 3, { market: DOGE })).to.be.revertedWithCustomError(vault, "MarketNotAllowed");
    });

    it("caps leverage and margin", async () => {
      const { vault, owner, open } = await loadFixture(withVenue);
      await vault.connect(owner).setRules(rules({ maxLeverage: 5, maxMargin: U(300) }));
      await expect(open("a", 300, 20)).to.be.revertedWithCustomError(vault, "OverLeverage");
      await expect(open("a", 300, 0)).to.be.revertedWithCustomError(vault, "OverLeverage");
      await expect(open("a", 301, 5)).to.be.revertedWithCustomError(vault, "OverMargin");
      await expect(open("a", 300, 5)).to.emit(vault, "OrderOpened");
    });

    it("caps the margin of all open orders together, and how many are open, so a losing position cannot be averaged down", async () => {
      const { vault, owner, open, close } = await loadFixture(withVenue);
      await vault.connect(owner).setRules(rules({ maxMargin: U(300) }));
      await open("a", 200, 1);
      await expect(open("b", 101, 1)).to.be.revertedWithCustomError(vault, "OverMargin");
      await open("b", 100, 1);
      expect(await vault.openMargin()).to.equal(U(300));
      await close("a", 200);
      expect([await vault.openMargin(), await vault.openCount()]).to.deep.equal([U(100), 1n]);
      await expect(open("c", 200, 1)).to.emit(vault, "OrderOpened");

      // With no margin cap, the number of open orders is still capped.
      const { vault: v2, open: open2 } = await loadFixture(withVenue);
      const max = Number(await v2.MAX_OPEN_ORDERS());
      for (let i = 0; i < max; i++) await open2(`n${i}`, 1, 1);
      await expect(open2("one-more", 1, 1)).to.be.revertedWithCustomError(v2, "TooManyOrders");
    });

    it("lets the owner close only at a price they accept, and write off an order the venue cannot close", async () => {
      const { vault, owner, agent, venue, open } = await loadFixture(withVenue);
      await vault.connect(owner).setRules(rules({ cooldown: 600 }));
      await open("a", 100, 1);
      await venue.settle(oid("a"), U(40));
      await expect(vault.connect(owner).closeOrderAtLeast(oid("a"), U(90)))
        .to.be.revertedWithCustomError(vault, "ReturnedTooLittle")
        .withArgs(U(40), U(90));
      expect((await vault.orders(oid("a"))).open).to.equal(true);
      await expect(vault.connect(owner).closeOrderAtLeast(oid("a"), U(40))).to.emit(vault, "OrderClosed").withArgs(oid("a"), U(40), U(60));

      await time.increase(600);
      await open("b", 100, 1);
      await expect(vault.connect(agent).writeOff(oid("b"))).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(owner).writeOff(oid("b"))).to.emit(vault, "OrderClosed").withArgs(oid("b"), 0, U(100));
      expect([await vault.openMargin(), await vault.openCount()]).to.deep.equal([0n, 0n]);
      await expect(open("c", 1, 1)).to.be.revertedWithCustomError(vault, "CooldownActive");
    });

    it("pauses new orders after a loss it measured itself, not after a win", async () => {
      const { vault, owner, token, open, close } = await loadFixture(withVenue);
      await vault.connect(owner).setRules(rules({ cooldown: 30 * 60 }));

      await open("win", 100, 3);
      await expect(close("win", 140)).to.emit(vault, "OrderClosed").withArgs(oid("win"), U(140), 0);
      await expect(open("next", 100, 3)).to.emit(vault, "OrderOpened");

      await expect(close("next", 46)).to.emit(vault, "OrderClosed").withArgs(oid("next"), U(46), U(54));
      expect(await token.balanceOf(vault.target)).to.equal(U(1000 + 40 - 54));
      expect(await vault.lossToday()).to.equal(U(54));
      await expect(open("revenge", 300, 20)).to.be.revertedWithCustomError(vault, "CooldownActive");
      await time.increase(29 * 60);
      await expect(open("revenge", 300, 20)).to.be.revertedWithCustomError(vault, "CooldownActive");
      await time.increase(2 * 60);
      await expect(open("revenge", 300, 20)).to.emit(vault, "OrderOpened");
    });

    it("stops new orders once the day's loss limit is reached, until the next day", async () => {
      const { vault, owner, open, close } = await loadFixture(withVenue);
      await vault.connect(owner).setRules(rules({ dailyLoss: U(100) }));
      await time.increaseTo((Math.floor((await time.latest()) / DAY) + 1) * DAY + 60);
      await open("a", 100, 2);
      await close("a", 40);
      await open("b", 100, 2);
      await close("b", 55);
      expect(await vault.lossToday()).to.equal(U(105));
      await expect(open("c", 10, 1)).to.be.revertedWithCustomError(vault, "OverDailyLoss");
      await time.increase(DAY);
      await expect(open("c", 10, 1)).to.emit(vault, "OrderOpened");
      expect(await vault.lossToday()).to.equal(0);
    });

    it("refuses orders in quiet hours, including a window that crosses midnight", async () => {
      const { vault, owner, open } = await loadFixture(withVenue);
      // 16:00-21:00 UTC is 01:00-06:00 in Seoul.
      await vault.connect(owner).setRules(rules({ quietStart: 16 * 60, quietEnd: 21 * 60 }));
      const midnight = (Math.floor((await time.latest()) / DAY) + 1) * DAY;
      await time.increaseTo(midnight + 15 * 3600);
      await expect(open("a", 10, 1)).to.emit(vault, "OrderOpened");
      await time.increaseTo(midnight + 16 * 3600 + 60);
      await expect(open("b", 10, 1)).to.be.revertedWithCustomError(vault, "QuietHours");
      await time.increaseTo(midnight + 21 * 3600 + 60);
      await expect(open("b", 10, 1)).to.emit(vault, "OrderOpened");

      const f = await withVenue();
      await f.vault.connect(f.owner).setRules(rules({ quietStart: 23 * 60, quietEnd: 2 * 60 }));
      const next = (Math.floor((await time.latest()) / DAY) + 1) * DAY;
      await time.increaseTo(next + 60 * 60);
      await expect(f.open("a", 10, 1)).to.be.revertedWithCustomError(f.vault, "QuietHours");
      await time.increaseTo(next + 3 * 3600);
      await expect(f.open("a", 10, 1)).to.emit(f.vault, "OrderOpened");
      await expect(f.vault.connect(f.owner).setRules(rules({ quietStart: 1440 }))).to.be.revertedWithCustomError(f.vault, "BadRules");
    });

    it("tightens rules at once and makes loosening wait a day", async () => {
      const { vault, owner, agent, stranger, open, close } = await loadFixture(withVenue);
      const strict = rules({ cooldown: 30 * 60, maxLeverage: 5 });
      await expect(vault.connect(agent).setRules(OFF)).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(owner).setRules(strict)).to.emit(vault, "RulesSet");
      expect((await vault.rules()).maxLeverage).to.equal(5);
      await expect(vault.connect(owner).setRules(rules({ cooldown: 60 * 60, maxLeverage: 3 }))).to.emit(vault, "RulesSet");
      expect((await vault.rules()).maxLeverage).to.equal(3);

      // Two minutes after a loss, the owner tries to switch the rules off.
      await open("a", 100, 3);
      await close("a", 46);
      await expect(vault.connect(owner).setRules(OFF)).to.emit(vault, "RulesQueued");
      expect((await vault.rules()).cooldown).to.equal(60 * 60);
      await expect(open("revenge", 300, 20)).to.be.revertedWithCustomError(vault, "CooldownActive");
      await expect(vault.connect(stranger).applyRules()).to.be.revertedWithCustomError(vault, "RulesLocked");

      await time.increase(DAY - 60);
      await expect(vault.connect(stranger).applyRules()).to.be.revertedWithCustomError(vault, "RulesLocked");
      await expect(open("b", 100, 20)).to.be.revertedWithCustomError(vault, "OverLeverage");
      await time.increase(120);
      await expect(vault.connect(stranger).applyRules()).to.emit(vault, "RulesSet");
      await expect(open("b", 100, 20)).to.emit(vault, "OrderOpened");
      await expect(vault.connect(stranger).applyRules()).to.be.revertedWithCustomError(vault, "NoPendingRules");
    });

    it("lets the owner cancel queued rules, and tightening clears the queue", async () => {
      const { vault, owner, agent } = await loadFixture(withVenue);
      await vault.connect(owner).setRules(rules({ maxLeverage: 5 }));
      await vault.connect(owner).setRules(rules({ maxLeverage: 10 }));
      await expect(vault.connect(agent).cancelRules()).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(owner).cancelRules()).to.emit(vault, "RulesCancelled");
      await expect(vault.connect(owner).cancelRules()).to.be.revertedWithCustomError(vault, "NoPendingRules");

      await vault.connect(owner).setRules(rules({ maxLeverage: 10 }));
      await vault.connect(owner).setRules(rules({ maxLeverage: 4 }));
      await time.increase(DAY + 60);
      await expect(vault.applyRules()).to.be.revertedWithCustomError(vault, "NoPendingRules");
      expect((await vault.rules()).maxLeverage).to.equal(4);
    });

    it("counts a liquidation as a loss, and lets nobody else close", async () => {
      const { vault, owner, stranger, venue, open } = await loadFixture(withVenue);
      await vault.connect(owner).setRules(rules({ cooldown: 30 * 60 }));
      await open("a", 100, 5);
      await expect(vault.connect(stranger).closeOrder(oid("a"))).to.be.revertedWithCustomError(vault, "NotAgent");
      await expect(venue.liquidate(oid("a"))).to.emit(vault, "OrderClosed").withArgs(oid("a"), 0, U(100));
      await expect(vault.connect(owner).closeOrder(oid("a"))).to.be.revertedWithCustomError(vault, "OrderNotOpen");
      await expect(open("b", 100, 5)).to.be.revertedWithCustomError(vault, "CooldownActive");
    });

    it("freezing blocks new orders but still lets positions close", async () => {
      const { vault, owner, open, close } = await loadFixture(withVenue);
      await open("a", 100, 2);
      await vault.connect(owner).setPaused(true);
      await expect(open("b", 100, 2)).to.be.revertedWithCustomError(vault, "Paused");
      await expect(close("a", 100)).to.emit(vault, "OrderClosed").withArgs(oid("a"), U(100), 0);
    });
  });

  describe("PancakeSwap venue (spot)", () => {
    const OFF = { cooldown: 0, maxLeverage: 0, quietStart: 0, quietEnd: 0, maxMargin: 0, dailyLoss: 0, maxSlippageBps: 0 };
    const oid = (name) => ethers.id(`order:${name}`);

    /** A pool of 90,000 USDT and 200 mBNB (450 each), a feed that says 450, and the adapter in front of them. */
    async function withDexNoRule() {
      const f = await deploy();
      const bnb = await ethers.deployContract("MockToken", ["Mock BNB", "mBNB"]);
      const router = await ethers.deployContract("MockRouter");
      const feed = await ethers.deployContract("MockFeed", [450n * 10n ** 8n]);
      await f.token.mint(router.target, U(90_000));
      await bnb.mint(router.target, U(200));
      const venue = await ethers.deployContract("PancakeSpotVenue", [router.target, f.token.target, [bnb.target]]);
      const market = await venue.marketOf(bnb.target);
      await f.vault.connect(f.owner).setVenue(venue.target, true);
      await f.vault.connect(f.owner).setSpotMarket(venue.target, market, bnb.target, feed.target, 3600);
      const order = (name, margin, more = {}) => ({ id: oid(name), venue: venue.target, market, long: true, margin: U(margin), leverage: 1, limit: 0, ...more });
      const buy = (name, margin, more) => f.vault.connect(f.agent).openOrder(order(name, margin, more));
      return { ...f, bnb, router, feed, venue, market, order, buy };
    }

    /** The same, with a 5% slippage rule: without one the agent may not trade spot at all. */
    async function withDex() {
      const f = await withDexNoRule();
      await f.vault.connect(f.owner).setRules({ ...OFF, maxSlippageBps: 500 });
      return f;
    }

    it("lets the agent neither buy nor sell spot while the slippage rule is off; the owner can still get out", async () => {
      const { vault, owner, agent, buy } = await loadFixture(withDexNoRule);
      await expect(buy("a", 100)).to.be.revertedWithCustomError(vault, "SlippageRuleOff");
      await vault.connect(owner).setRules({ ...OFF, maxSlippageBps: 100 });
      await buy("a", 100);
      // Loosening the rule back to off waits, and once it is off the agent cannot sell either.
      await vault.connect(owner).setRules(OFF);
      await time.increase(24 * 60 * 60);
      await vault.applyRules();
      await expect(vault.connect(agent).closeOrder(oid("a"))).to.be.revertedWithCustomError(vault, "SlippageRuleOff");
      await expect(vault.connect(owner).closeOrder(oid("a"))).to.emit(vault, "OrderClosed");
    });

    it("lets the owner refuse a sandwiched sale with a minimum", async () => {
      const { vault, owner, attacker, token, bnb, router, buy } = await loadFixture(withDex);
      await buy("a", 100);
      await bnb.mint(attacker.address, U(20));
      await bnb.connect(attacker).approve(router.target, U(20));
      await router.connect(attacker).swapExactTokensForTokens(U(20), 0, [bnb.target, token.target], attacker.address, 2n ** 40n);
      await expect(vault.connect(owner).closeOrderAtLeast(oid("a"), U(98))).to.be.revertedWithCustomError(vault, "ReturnedTooLittle");
      expect((await vault.orders(oid("a"))).open).to.equal(true);
    });

    it("rescues a spot token after a write-off, but never one that backs an open order, nor the stablecoin", async () => {
      const { vault, owner, agent, attacker, token, bnb, buy } = await loadFixture(withDex);
      await buy("a", 100);
      await buy("b", 100);
      const held = (await vault.orders(oid("a"))).held;
      await expect(vault.connect(owner).rescue(bnb.target, owner.address, 1)).to.be.revertedWithCustomError(vault, "InsufficientBalance");
      await expect(vault.connect(owner).rescue(token.target, owner.address, 1)).to.be.revertedWithCustomError(vault, "BadRules");
      await expect(vault.connect(agent).rescue(bnb.target, agent.address, 1)).to.be.revertedWithCustomError(vault, "NotOwner");

      await vault.connect(owner).writeOff(oid("a"));
      await expect(vault.connect(owner).rescue(bnb.target, owner.address, held + 1n)).to.be.revertedWithCustomError(vault, "InsufficientBalance");

      // Under a withdrawal delay a rescue waits like a withdrawal.
      await vault.connect(owner).setWithdrawDelay(2 * 24 * 60 * 60);
      await expect(vault.connect(owner).rescue(bnb.target, attacker.address, held)).to.be.revertedWithCustomError(vault, "WithdrawNotRequested");
      await vault.connect(owner).requestRescue(bnb.target, owner.address, held);
      await expect(vault.connect(owner).rescue(bnb.target, owner.address, held)).to.be.revertedWithCustomError(vault, "WithdrawLocked");
      await time.increase(2 * 24 * 60 * 60);
      await expect(vault.connect(owner).rescue(bnb.target, owner.address, held)).to.emit(vault, "Rescued");
      expect(await bnb.balanceOf(owner.address)).to.equal(held);
      expect(await vault.heldTotal(bnb.target)).to.equal((await vault.orders(oid("b"))).held);
    });

    it("buys through the router into the vault, and sells exactly that back to the vault only", async () => {
      const { vault, agent, stranger, token, bnb, venue, buy } = await loadFixture(withDex);
      await expect(buy("a", 100)).to.emit(venue, "Bought");
      const held = await bnb.balanceOf(vault.target);
      expect(held).to.be.closeTo(U(0.2214), U(0.0005)); // 100 / 450, less the fee and the price impact
      expect(await bnb.balanceOf(venue.target)).to.equal(0);
      expect(await token.balanceOf(vault.target)).to.equal(U(900));
      expect(await token.balanceOf(venue.target)).to.equal(0);
      expect(await token.allowance(vault.target, venue.target)).to.equal(0);
      expect(await bnb.allowance(vault.target, venue.target)).to.equal(0);
      expect((await venue.positions(vault.target, oid("a"))).amount).to.equal(held);
      expect((await vault.orders(oid("a"))).held).to.equal(held);

      // Nobody else can touch the position, and the adapter has no other way to move it.
      await expect(venue.connect(stranger).close(oid("a"), 0)).to.be.revertedWithCustomError(venue, "NoPosition");

      await expect(vault.connect(agent).closeOrder(oid("a"))).to.emit(venue, "Sold");
      expect(await bnb.balanceOf(vault.target)).to.equal(0);
      expect(await bnb.balanceOf(venue.target)).to.equal(0);
      expect(await bnb.allowance(vault.target, venue.target)).to.equal(0);
      const back = (await token.balanceOf(vault.target)) - U(900);
      expect(back).to.be.closeTo(U(99.5), U(0.1)); // the round trip costs two fees
      expect(await vault.lossToday()).to.equal(U(100) - back);
    });

    it("is spot only, trades listed tokens only, and only for a vault that checks the fills itself", async () => {
      const { vault, owner, token, bnb, router, feed, venue, buy } = await loadFixture(withDex);
      await expect(buy("a", 100, { leverage: 2 })).to.be.revertedWithCustomError(venue, "SpotOnly");
      await expect(buy("a", 100, { long: false })).to.be.revertedWithCustomError(venue, "SpotOnly");
      // A market the owner allowlisted by mistake still cannot be traded if the adapter does not list it.
      const other = await ethers.deployContract("MockToken", ["Other", "OTH"]);
      const market = await venue.marketOf(other.target);
      await vault.connect(owner).setSpotMarket(venue.target, market, other.target, feed.target, 3600);
      await expect(buy("a", 100, { market })).to.be.revertedWithCustomError(venue, "UnknownMarket");
      // A listed token on a plain market, with no feed for the vault to price it: refused.
      const plain = await ethers.deployContract("PancakeSpotVenue", [router.target, token.target, [bnb.target]]);
      await vault.connect(owner).setVenue(plain.target, true);
      await vault.connect(owner).setMarket(plain.target, await plain.marketOf(bnb.target), true);
      await expect(buy("a", 100, { venue: plain.target, market: await plain.marketOf(bnb.target) })).to.be.revertedWithCustomError(plain, "NotSpotMarket");
    });

    it("honours the agent's own minimum", async () => {
      const { venue, buy } = await loadFixture(withDex);
      await expect(buy("a", 100, { limit: U(0.2222) })).to.be.revertedWith("INSUFFICIENT_OUTPUT_AMOUNT");
      await expect(buy("a", 100, { limit: U(0.22) })).to.emit(venue, "Bought");
    });

    it("refuses a fill too far from the price feed once the owner sets a slippage rule", async () => {
      const { vault, owner, venue, buy } = await loadFixture(withDex);
      // A loose 5% rule: a 900 buy moves this pool by about one percent and still goes through.
      await expect(buy("big-before", 900)).to.emit(venue, "Bought");
      await vault.connect(owner).closeOrder(oid("big-before"));

      await vault.connect(owner).setRules({ ...OFF, maxSlippageBps: 100 });
      await expect(buy("big", 890)).to.be.revertedWithCustomError(vault, "FillOffPrice");
      await expect(buy("small", 100)).to.emit(venue, "Bought");
      await expect(vault.connect(owner).setRules({ ...OFF, maxSlippageBps: 10_001 })).to.be.revertedWithCustomError(vault, "BadRules");
    });

    it("stops a hijacked agent selling the position into a pool pushed out of line, and still lets the owner out", async () => {
      const { vault, owner, agent, attacker, token, bnb, router, venue, buy } = await loadFixture(withDex);
      await vault.connect(owner).setRules({ ...OFF, maxSlippageBps: 100 });
      await buy("a", 100);

      // The attacker dumps 20 mBNB into the pool: the price there falls by about a sixth.
      await bnb.mint(attacker.address, U(20));
      await bnb.connect(attacker).approve(router.target, U(20));
      await router.connect(attacker).swapExactTokensForTokens(U(20), 0, [bnb.target, token.target], attacker.address, 2n ** 40n);

      await expect(vault.connect(agent).closeOrder(oid("a"))).to.be.revertedWithCustomError(vault, "FillOffPrice");
      expect((await vault.orders(oid("a"))).open).to.equal(true);
      // The owner can always get out at the market's price; the vault counts the loss.
      await expect(vault.connect(owner).closeOrder(oid("a"))).to.emit(venue, "Sold");
      expect(await vault.lossToday()).to.be.closeTo(U(17.6), U(0.5));
    });

    it("will not check against a stale price", async () => {
      const { vault, owner, venue, feed, buy } = await loadFixture(withDex);
      await vault.connect(owner).setRules({ ...OFF, maxSlippageBps: 100 });
      await time.increase(3601);
      await expect(buy("a", 100)).to.be.revertedWithCustomError(vault, "StalePrice");
      await feed.set(450n * 10n ** 8n);
      await expect(buy("a", 100)).to.emit(venue, "Bought");
    });

    it("checks spot fills itself, even at a venue that ignores the slippage cap", async () => {
      const { vault, owner, agent, attacker, token, bnb, router, feed, market } = await loadFixture(withDex);
      const lazy = await ethers.deployContract("LazySpotVenue", [router.target, token.target, bnb.target]);
      await vault.connect(owner).setVenue(lazy.target, true);
      await vault.connect(owner).setSpotMarket(lazy.target, market, bnb.target, feed.target, 3600);
      const buy = (name, margin) => vault.connect(agent).openOrder({ id: oid(name), venue: lazy.target, market, long: true, margin: U(margin), leverage: 1, limit: 0 });

      // A loose 5% rule: the venue fills a large order at whatever the pool gives, within it.
      await expect(buy("before", 900)).to.emit(vault, "OrderOpened");
      await vault.connect(owner).closeOrder(oid("before"));

      await vault.connect(owner).setRules({ ...OFF, maxSlippageBps: 100 });
      await expect(buy("big", 890)).to.be.revertedWithCustomError(vault, "FillOffPrice");
      await expect(buy("a", 100)).to.emit(vault, "OrderOpened");
      expect(await bnb.balanceOf(vault.target)).to.be.closeTo(U(0.2214), U(0.0005));

      // The pool is pushed out of line: the agent cannot sell into it, the owner still can.
      await bnb.mint(attacker.address, U(20));
      await bnb.connect(attacker).approve(router.target, U(20));
      await router.connect(attacker).swapExactTokensForTokens(U(20), 0, [bnb.target, token.target], attacker.address, 2n ** 40n);
      await expect(vault.connect(agent).closeOrder(oid("a"))).to.be.revertedWithCustomError(vault, "FillOffPrice");
      expect(await bnb.allowance(vault.target, lazy.target)).to.equal(0);
      await expect(vault.connect(owner).closeOrder(oid("a"))).to.emit(vault, "OrderClosed");
      expect(await bnb.balanceOf(vault.target)).to.equal(0);
    });

    it("will not price a spot fill from a stale feed, and the owner can still get out", async () => {
      const { vault, owner, agent, token, bnb, router, feed, market } = await loadFixture(withDex);
      const lazy = await ethers.deployContract("LazySpotVenue", [router.target, token.target, bnb.target]);
      await vault.connect(owner).setVenue(lazy.target, true);
      await vault.connect(owner).setSpotMarket(lazy.target, market, bnb.target, feed.target, 3600);
      await vault.connect(owner).setRules({ ...OFF, maxSlippageBps: 100 });
      const buy = (name) => vault.connect(agent).openOrder({ id: oid(name), venue: lazy.target, market, long: true, margin: U(100), leverage: 1, limit: 0 });
      await buy("a");
      await time.increase(3601);
      await expect(buy("b")).to.be.revertedWithCustomError(vault, "StalePrice");
      await expect(vault.connect(agent).closeOrder(oid("a"))).to.be.revertedWithCustomError(vault, "StalePrice");
      await expect(vault.connect(owner).closeOrder(oid("a"))).to.emit(vault, "OrderClosed");
      await feed.set(450n * 10n ** 8n);
      await expect(buy("b")).to.emit(vault, "OrderOpened");
    });

    it("sets a spot market's feed once, and only the owner can", async () => {
      const { vault, owner, agent, token, bnb, feed, venue, market } = await loadFixture(withDex);
      await expect(vault.connect(owner).setSpotMarket(venue.target, market, bnb.target, feed.target, 60)).to.be.revertedWithCustomError(vault, "BadRules");
      const other = ethers.id("other");
      await expect(vault.connect(agent).setSpotMarket(venue.target, other, bnb.target, feed.target, 60)).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(owner).setSpotMarket(venue.target, other, token.target, feed.target, 60)).to.be.revertedWithCustomError(vault, "ZeroAddress");
      await expect(vault.connect(owner).setSpotMarket(venue.target, other, bnb.target, feed.target, 0)).to.be.revertedWithCustomError(vault, "BadRules");
      await expect(vault.connect(owner).setSpotMarket(venue.target, other, bnb.target, feed.target, 60)).to.emit(vault, "SpotMarketSet");
      expect(await vault.isMarket(venue.target, other)).to.equal(true);
    });

    it("counts a loss on the exchange like any other: the pause starts", async () => {
      const { vault, owner, agent, buy } = await loadFixture(withDex);
      await vault.connect(owner).setRules({ ...OFF, cooldown: 1800, maxSlippageBps: 100 });
      await buy("a", 100);
      await expect(vault.connect(agent).closeOrder(oid("a"))).to.emit(vault, "OrderClosed");
      await expect(buy("b", 100)).to.be.revertedWithCustomError(vault, "CooldownActive");
      await time.increase(1800);
      await expect(buy("b", 100)).to.emit(vault, "OrderOpened");
    });
  });

  describe("testnet factory", () => {
    it("gives the caller a funded vault they own, in one transaction", async () => {
      const [, user, agentKey, attacker] = await ethers.getSigners();
      const token = await ethers.deployContract("MockUSDT");
      const venue = await ethers.deployContract("MockVenue", [token.target]);
      const factory = await ethers.deployContract("BannsTestnetFactory", [token.target, venue.target]);
      const gas = ethers.parseEther("0.002");
      const before = await ethers.provider.getBalance(agentKey.address);

      await expect(factory.connect(user).create(agentKey.address, U(20), U(60), { value: gas })).to.emit(factory, "VaultCreated");
      const vault = await ethers.getContractAt("BannsVault", await factory.vaultOf(user.address));
      expect(await vault.owner()).to.equal(user.address);
      expect(await vault.agent()).to.equal(agentKey.address);
      expect(await vault.isVenue(venue.target)).to.equal(true);
      expect(await vault.isMarket(venue.target, await factory.MARKET())).to.equal(true);
      expect(await token.balanceOf(vault.target)).to.equal(U(1000));
      expect((await ethers.provider.getBalance(agentKey.address)) - before).to.equal(gas);

      // The factory keeps no power over the vault it made.
      expect(await vault.owner()).to.not.equal(factory.target);
      await expect(vault.connect(agentKey).spendAutonomous(attacker.address, U(500), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "PayeeNotAllowed");
      await expect(vault.connect(agentKey).withdraw(attacker.address, U(1000))).to.be.revertedWithCustomError(vault, "NotOwner");
      await vault.connect(user).withdraw(user.address, U(10));
      expect(await token.balanceOf(user.address)).to.equal(U(10));
    });
  });

  describe("limits on money leaving", () => {
    const DAY = 24 * 60 * 60;

    it("lowers a spending limit at once and makes raising one wait a day", async () => {
      const { vault, owner, agent, cafe, stranger } = await loadFixture(deploy);
      await expect(vault.connect(owner).setPolicy(U(10), U(60))).to.emit(vault, "PolicyUpdated").withArgs(U(10), U(60));
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(15), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "OverTxLimit");

      // One limit up, one down: the lower daily limit applies at once, the raise waits.
      await expect(vault.connect(owner).setPolicy(U(500), U(50)))
        .to.emit(vault, "PolicyUpdated").withArgs(U(10), U(50))
        .and.to.emit(vault, "PolicyQueued");
      expect(await vault.perTxLimit()).to.equal(U(10));
      expect(await vault.dailyLimit()).to.equal(U(50));
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(15), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "OverTxLimit");
      await expect(vault.connect(stranger).applyPolicy()).to.be.revertedWithCustomError(vault, "PolicyLocked");

      await time.increase(DAY);
      await expect(vault.connect(stranger).applyPolicy()).to.emit(vault, "PolicyUpdated").withArgs(U(500), U(50));
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(15), ethers.ZeroHash)).to.emit(vault, "AutonomousSpend");
      await expect(vault.connect(stranger).applyPolicy()).to.be.revertedWithCustomError(vault, "NoPendingPolicy");
    });

    it("applies the stricter half of a mixed rules change at once", async () => {
      const { vault, owner } = await loadFixture(deploy);
      const base = { cooldown: 600, maxLeverage: 5, quietStart: 0, quietEnd: 0, maxMargin: U(100), dailyLoss: U(50), maxSlippageBps: 100 };
      await vault.connect(owner).setRules(base);
      // Leverage down to 3 (stricter), margin up to 500 (looser): leverage applies now, the set waits.
      await expect(vault.connect(owner).setRules({ ...base, maxLeverage: 3, maxMargin: U(500), maxSlippageBps: 0 }))
        .to.emit(vault, "RulesQueued");
      const r = await vault.rules();
      expect(r.maxLeverage).to.equal(3);
      expect(r.maxMargin).to.equal(U(100));
      expect(r.maxSlippageBps).to.equal(100, "switching a cap off is looser and waits");
      await time.increase(DAY);
      await vault.applyRules();
      expect((await vault.rules()).maxMargin).to.equal(U(500));
    });

    it("drops everything the old owner key queued when the vault is handed to a new owner", async () => {
      const { vault, owner, stranger, cafe } = await loadFixture(deploy);
      await vault.connect(owner).setWithdrawDelay(DAY);
      await vault.connect(owner).setPolicy(U(500), U(500));
      await vault.connect(owner).setRules({ cooldown: 0, maxLeverage: 0, quietStart: 0, quietEnd: 0, maxMargin: 0, dailyLoss: 0, maxSlippageBps: 0 });
      await vault.connect(owner).setAgent(stranger.address);
      await vault.connect(owner).setWithdrawDelay(0);
      await vault.connect(owner).requestWithdraw(stranger.address, U(1));
      await vault.connect(owner).setOwner(cafe.address);
      await time.increase(DAY);
      await expect(vault.applyPolicy()).to.be.revertedWithCustomError(vault, "NoPendingPolicy");
      await expect(vault.applyAgent()).to.be.revertedWithCustomError(vault, "NoPendingAgent");
      await expect(vault.applyWithdrawDelay()).to.be.revertedWithCustomError(vault, "NoPendingDelay");
      await expect(vault.connect(cafe).withdraw(stranger.address, U(1))).to.be.revertedWithCustomError(vault, "WithdrawNotRequested");
      expect(await vault.pendingRulesAt()).to.equal(0);
    });

    it("lets the owner cancel a queued raise, and lowering clears the queue", async () => {
      const { vault, owner, agent } = await loadFixture(deploy);
      await vault.connect(owner).setPolicy(U(500), U(500));
      await expect(vault.connect(agent).cancelPolicy()).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(owner).cancelPolicy()).to.emit(vault, "PolicyCancelled");
      await expect(vault.connect(owner).cancelPolicy()).to.be.revertedWithCustomError(vault, "NoPendingPolicy");

      await vault.connect(owner).setPolicy(U(500), U(500));
      await vault.connect(owner).setPolicy(U(5), U(5));
      await time.increase(DAY);
      await expect(vault.applyPolicy()).to.be.revertedWithCustomError(vault, "NoPendingPolicy");
      expect(await vault.perTxLimit()).to.equal(U(5));
    });

    it("makes a withdrawal wait once the owner sets a delay", async () => {
      const { vault, owner, agent, stranger, token } = await loadFixture(deploy);
      await expect(vault.connect(agent).setWithdrawDelay(DAY)).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(owner).setWithdrawDelay(31 * DAY)).to.be.revertedWithCustomError(vault, "BadDelay");
      await expect(vault.connect(owner).setWithdrawDelay(2 * DAY)).to.emit(vault, "WithdrawDelaySet").withArgs(2 * DAY);

      await expect(vault.connect(owner).withdraw(owner.address, U(100))).to.be.revertedWithCustomError(vault, "WithdrawNotRequested");
      await expect(vault.connect(agent).requestWithdraw(agent.address, U(100))).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(owner).requestWithdraw(owner.address, U(100))).to.emit(vault, "WithdrawRequested");
      await expect(vault.connect(owner).withdraw(owner.address, U(100))).to.be.revertedWithCustomError(vault, "WithdrawLocked");
      // Only the withdrawal that was requested.
      await time.increase(2 * DAY);
      await expect(vault.connect(owner).withdraw(stranger.address, U(100))).to.be.revertedWithCustomError(vault, "WithdrawNotRequested");
      await expect(vault.connect(owner).withdraw(owner.address, U(101))).to.be.revertedWithCustomError(vault, "WithdrawNotRequested");
      await vault.connect(owner).withdraw(owner.address, U(100));
      expect(await token.balanceOf(owner.address)).to.equal(U(100));
      // A request is used up by its withdrawal.
      await expect(vault.connect(owner).withdraw(owner.address, U(100))).to.be.revertedWithCustomError(vault, "WithdrawNotRequested");

      await vault.connect(owner).requestWithdraw(owner.address, U(50));
      await expect(vault.connect(owner).cancelWithdraw()).to.emit(vault, "WithdrawCancelled");
      await expect(vault.connect(owner).cancelWithdraw()).to.be.revertedWithCustomError(vault, "WithdrawNotRequested");
    });

    it("lengthens the delay at once, drops what was lined up before, and makes shortening wait", async () => {
      const { vault, owner, stranger } = await loadFixture(deploy);
      // A request made while there was no delay must not become a way round one.
      await vault.connect(owner).requestWithdraw(owner.address, U(1000));
      await vault.connect(owner).setWithdrawDelay(3 * DAY);
      await expect(vault.connect(owner).withdraw(owner.address, U(1000))).to.be.revertedWithCustomError(vault, "WithdrawNotRequested");

      // Shortening waits for the delay itself, not just a day.
      await expect(vault.connect(owner).setWithdrawDelay(0)).to.emit(vault, "WithdrawDelayQueued");
      expect(await vault.withdrawDelay()).to.equal(3 * DAY);
      await time.increase(2 * DAY);
      await expect(vault.connect(stranger).applyWithdrawDelay()).to.be.revertedWithCustomError(vault, "DelayLocked");
      await time.increase(DAY);
      await expect(vault.connect(stranger).applyWithdrawDelay()).to.emit(vault, "WithdrawDelaySet").withArgs(0);
      await vault.connect(owner).withdraw(owner.address, U(1000));
      await expect(vault.applyWithdrawDelay()).to.be.revertedWithCustomError(vault, "NoPendingDelay");
    });

    it("gives the owner key no way round the delay: not by an approval, a new agent, a new venue or a higher limit", async () => {
      const { vault, owner, agent, attacker, cafe, token, domain } = await loadFixture(deploy);
      const venue = await ethers.deployContract("MockVenue", [token.target]);
      const ETH = ethers.id("ETH-USD");
      // Signed and shown to the vault before the delay existed: it must not count.
      const early = await makeBann({ payee: attacker.address, max: 900, ttl: 30 * DAY });
      const earlySig = await owner.signTypedData(domain, TYPES, early);
      await vault.announceBann(early, earlySig);
      await vault.connect(owner).setWithdrawDelay(2 * DAY);

      // The owner tries to make itself the agent: a new agent key waits for the delay too.
      await expect(vault.connect(owner).setAgent(owner.address)).to.emit(vault, "AgentQueued");
      await expect(vault.applyAgent()).to.be.revertedWithCustomError(vault, "AgentLocked");
      expect(await vault.agent()).to.equal(agent.address);
      await expect(vault.connect(owner).spendAutonomous(cafe.address, U(1), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "NotAgent");

      // Even through the real agent, approvals wait.
      await expect(vault.connect(agent).spendWithBann(early, earlySig, U(900))).to.be.revertedWithCustomError(vault, "WithdrawLocked");
      const bann = await makeBann({ payee: attacker.address, max: 900, ttl: 30 * DAY });
      const sig = await owner.signTypedData(domain, TYPES, bann);
      await expect(vault.connect(agent).spendWithBann(bann, sig, U(900))).to.be.revertedWithCustomError(vault, "WithdrawLocked");
      await expect(vault.announceBann({ ...bann, payee: cafe.address }, sig)).to.be.revertedWithCustomError(vault, "BadSignature");
      await expect(vault.announceBann(bann, sig)).to.emit(vault, "BannAnnounced");
      await expect(vault.connect(agent).spendWithBann(bann, sig, U(900))).to.be.revertedWithCustomError(vault, "WithdrawLocked");

      // A venue of the owner's own making is somewhere money could go: it waits too.
      await vault.connect(owner).setVenue(venue.target, true);
      await vault.connect(owner).setMarket(venue.target, ETH, true);
      const order = { id: ethers.id("order:out"), venue: venue.target, market: ETH, long: true, margin: U(900), leverage: 1, limit: 0 };
      expect(await vault.isVenue(venue.target)).to.equal(false);
      expect(await vault.isMarket(venue.target, ETH)).to.equal(false);
      await expect(vault.connect(agent).openOrder(order)).to.be.revertedWithCustomError(vault, "VenueNotAllowed");

      // Raising the pocket money, and loosening a trading rule, wait for the withdrawal delay, not just a day.
      await vault.connect(owner).setRules({ cooldown: 0, maxLeverage: 0, quietStart: 0, quietEnd: 0, maxMargin: 0, dailyLoss: 0, maxSlippageBps: 100 });
      await vault.connect(owner).setRules({ cooldown: 0, maxLeverage: 0, quietStart: 0, quietEnd: 0, maxMargin: 0, dailyLoss: 0, maxSlippageBps: 0 });
      await vault.connect(owner).setPolicy(U(900), U(900));
      await time.increase(DAY);
      await expect(vault.applyPolicy()).to.be.revertedWithCustomError(vault, "PolicyLocked");
      await expect(vault.applyRules()).to.be.revertedWithCustomError(vault, "RulesLocked");

      // What is left is the pocket money: 20 at a time, 60 a day, to an allowlisted payee.
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(21), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "OverTxLimit");
      expect(await token.balanceOf(attacker.address)).to.equal(0);

      // After the delay, each of them goes through.
      await time.increase(DAY);
      await expect(vault.connect(agent).spendWithBann(bann, sig, U(900))).to.emit(vault, "BannExecuted");
      expect(await vault.isVenue(venue.target)).to.equal(true);
      expect(await vault.isMarket(venue.target, ETH)).to.equal(true);
      await expect(vault.applyPolicy()).to.emit(vault, "PolicyUpdated");
      await expect(vault.applyRules()).to.emit(vault, "RulesSet");
      await expect(vault.applyAgent()).to.emit(vault, "AgentSet").withArgs(owner.address);
    });

    it("lets a spot market's feed take effect only after the delay, even on a market allowlisted before", async () => {
      const { vault, owner, token } = await loadFixture(deploy);
      const venue = await ethers.deployContract("MockVenue", [token.target]);
      const bnb = await ethers.deployContract("MockToken", ["Mock BNB", "mBNB"]);
      const feed = await ethers.deployContract("MockFeed", [450n * 10n ** 8n]);
      const M = ethers.id("BNB-USD");
      await vault.connect(owner).setVenue(venue.target, true);
      await vault.connect(owner).setMarket(venue.target, M, true);
      expect(await vault.isMarket(venue.target, M)).to.equal(true);
      await vault.connect(owner).setWithdrawDelay(2 * DAY);
      await vault.connect(owner).setSpotMarket(venue.target, M, bnb.target, feed.target, 3600);
      expect(await vault.isMarket(venue.target, M)).to.equal(false);
      await time.increase(2 * DAY);
      expect(await vault.isMarket(venue.target, M)).to.equal(true);
    });

    it("switches a leaked agent key off at once, and lets the owner cancel a queued one", async () => {
      const { vault, owner, agent, stranger, cafe } = await loadFixture(deploy);
      await vault.connect(owner).setWithdrawDelay(2 * DAY);
      await expect(vault.connect(owner).setAgent(ethers.ZeroAddress)).to.emit(vault, "AgentSet").withArgs(ethers.ZeroAddress);
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(1), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "NotAgent");
      await vault.connect(owner).setAgent(stranger.address);
      await expect(vault.connect(stranger).cancelAgent()).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(owner).cancelAgent()).to.emit(vault, "AgentCancelled");
      await time.increase(2 * DAY);
      await expect(vault.applyAgent()).to.be.revertedWithCustomError(vault, "NoPendingAgent");
      expect(await vault.agent()).to.equal(ethers.ZeroAddress);
    });
  });

  describe("refusals on the record (attempt)", () => {
    const sel = (vault, name) => vault.interface.getError(name).selector;

    it("records a refused call as an event and a count, and changes nothing else", async () => {
      const { vault, agent, attacker, token } = await loadFixture(deploy);
      const call = vault.interface.encodeFunctionData("spendAutonomous", [attacker.address, U(500), ethers.ZeroHash]);
      await expect(vault.connect(agent).attempt(call))
        .to.emit(vault, "Refused")
        .withArgs(agent.address, call.slice(0, 10), sel(vault, "PayeeNotAllowed"), ethers.keccak256(call));
      expect(await vault.refusals()).to.equal(1);
      expect(await token.balanceOf(attacker.address)).to.equal(0);
      expect(await token.balanceOf(vault.target)).to.equal(U(1000));
    });

    it("checks the call exactly as if the agent had sent it directly", async () => {
      const { vault, agent, owner, cafe, attacker, token } = await loadFixture(deploy);
      const through = (fn, args) => vault.connect(agent).attempt(vault.interface.encodeFunctionData(fn, args));

      // An allowed call goes through and is not counted.
      await expect(through("spendAutonomous", [cafe.address, U(15), ethers.id("coffee")])).to.emit(vault, "AutonomousSpend").withArgs(cafe.address, U(15), ethers.id("coffee"));
      expect(await token.balanceOf(cafe.address)).to.equal(U(15));
      expect(await vault.refusals()).to.equal(0);

      // The agent is still only the agent: owner calls are refused, whichever way they arrive.
      for (const [fn, args] of [
        ["setPolicy", [ethers.MaxUint256, ethers.MaxUint256]],
        ["withdraw", [attacker.address, U(985)]],
        ["setMerchant", [attacker.address, true]],
        ["setAgent", [attacker.address]],
        ["setOwner", [attacker.address]],
        ["setWithdrawDelay", [0]],
      ]) {
        const data = vault.interface.encodeFunctionData(fn, args);
        await expect(vault.connect(agent).attempt(data)).to.emit(vault, "Refused").withArgs(agent.address, data.slice(0, 10), sel(vault, "NotOwner"), ethers.keccak256(data));
      }
      expect(await vault.refusals()).to.equal(6);
      expect(await vault.owner()).to.equal(owner.address);
      expect(await vault.agent()).to.equal(agent.address);
      expect(await token.balanceOf(attacker.address)).to.equal(0);
    });

    it("is for the agent only, and cannot be nested", async () => {
      const { vault, agent, owner, stranger, cafe } = await loadFixture(deploy);
      const pay = vault.interface.encodeFunctionData("spendAutonomous", [cafe.address, U(1), ethers.ZeroHash]);
      await expect(vault.connect(stranger).attempt(pay)).to.be.revertedWithCustomError(vault, "NotAgent");
      await expect(vault.connect(owner).attempt(pay)).to.be.revertedWithCustomError(vault, "NotAgent");

      const nested = vault.interface.encodeFunctionData("attempt", [pay]);
      await expect(vault.connect(agent).attempt(nested)).to.emit(vault, "Refused").withArgs(agent.address, nested.slice(0, 10), sel(vault, "NotAgent"), ethers.keccak256(nested));
      // After a refused call the vault is back to taking direct calls as before.
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(1), ethers.ZeroHash)).to.emit(vault, "AutonomousSpend");
      await expect(vault.connect(stranger).spendAutonomous(cafe.address, U(1), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "NotAgent");
    });

    it("records a refused order with the rule that stopped it", async () => {
      const { vault, agent, owner, token } = await loadFixture(deploy);
      const venue = await ethers.deployContract("MockVenue", [token.target]);
      const ETH = ethers.id("ETH-USD");
      await vault.connect(owner).setVenue(venue.target, true);
      await vault.connect(owner).setMarket(venue.target, ETH, true);
      await vault.connect(owner).setRules({ cooldown: 1800, maxLeverage: 5, quietStart: 0, quietEnd: 0, maxMargin: 0, dailyLoss: 0, maxSlippageBps: 0 });
      const order = (name, leverage) => vault.interface.encodeFunctionData("openOrder", [{ id: ethers.id(name), venue: venue.target, market: ETH, long: true, margin: U(100), leverage, limit: 0 }]);

      await expect(vault.connect(agent).attempt(order("a", 20))).to.emit(vault, "Refused").withArgs(agent.address, order("a", 20).slice(0, 10), sel(vault, "OverLeverage"), ethers.keccak256(order("a", 20)));
      await expect(vault.connect(agent).attempt(order("a", 3))).to.emit(vault, "OrderOpened");
      await venue.settle(ethers.id("a"), U(46));
      await expect(vault.connect(agent).attempt(vault.interface.encodeFunctionData("closeOrder", [ethers.id("a")]))).to.emit(vault, "OrderClosed").withArgs(ethers.id("a"), U(46), U(54));
      await expect(vault.connect(agent).attempt(order("b", 3))).to.emit(vault, "Refused").withArgs(agent.address, order("b", 3).slice(0, 10), sel(vault, "CooldownActive"), ethers.keccak256(order("b", 3)));
      expect(await vault.refusals()).to.equal(2);
    });
  });

  describe("owner controls", () => {
    it("pauses both lanes", async () => {
      const { vault, agent, owner, cafe, merchant, domain } = await loadFixture(deploy);
      await expect(vault.connect(agent).setPaused(true)).to.be.revertedWithCustomError(vault, "NotOwner");
      await vault.connect(owner).setPaused(true);
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(1), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "Paused");
      const bann = await makeBann({ payee: merchant.address, max: 10 });
      await expect(vault.connect(agent).spendWithBann(bann, await owner.signTypedData(domain, TYPES, bann), U(10))).to.be.revertedWithCustomError(vault, "Paused");
    });

    it("rotates the agent key", async () => {
      const { vault, agent, owner, stranger, cafe } = await loadFixture(deploy);
      await expect(vault.connect(owner).setAgent(stranger.address)).to.emit(vault, "AgentSet").withArgs(stranger.address);
      await expect(vault.connect(agent).spendAutonomous(cafe.address, U(1), ethers.ZeroHash)).to.be.revertedWithCustomError(vault, "NotAgent");
      await expect(vault.connect(stranger).spendAutonomous(cafe.address, U(1), ethers.ZeroHash)).to.emit(vault, "AutonomousSpend");
    });

    it("anchors audit roots from the agent or owner only", async () => {
      const { vault, agent, stranger } = await loadFixture(deploy);
      const root = ethers.id("audit-root");
      await expect(vault.connect(agent).anchorAudit(root, 42)).to.emit(vault, "AuditAnchored").withArgs(root, 42);
      await expect(vault.connect(stranger).anchorAudit(root, 43)).to.be.revertedWithCustomError(vault, "NotAgent");
    });

    it("lets only the owner withdraw", async () => {
      const { vault, owner, agent, token } = await loadFixture(deploy);
      await expect(vault.connect(agent).withdraw(agent.address, U(1))).to.be.revertedWithCustomError(vault, "NotOwner");
      await vault.connect(owner).withdraw(owner.address, U(100));
      expect(await token.balanceOf(owner.address)).to.equal(U(100));
    });
  });
});
