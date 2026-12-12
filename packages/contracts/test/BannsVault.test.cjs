const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-network-helpers");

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
    const OFF = { cooldown: 0, maxLeverage: 0, quietStart: 0, quietEnd: 0, maxMargin: 0, dailyLoss: 0 };
    const rules = (r) => ({ ...OFF, ...r });
    const oid = (name) => ethers.id(`order:${name}`);
    const DAY = 24 * 60 * 60;

    async function withVenue() {
      const f = await deploy();
      const venue = await ethers.deployContract("MockVenue", [f.token.target]);
      await f.token.mint(venue.target, U(1000));
      await f.vault.connect(f.owner).setVenue(venue.target, true);
      const open = (name, margin, leverage) => f.vault.connect(f.agent).openOrder(oid(name), venue.target, U(margin), leverage, "0x");
      /** Close an order after the market left it worth `worth`. */
      const close = async (name, worth) => {
        await venue.settle(oid(name), U(worth));
        return f.vault.connect(f.agent).closeOrder(oid(name));
      };
      return { ...f, venue, open, close };
    }

    it("opens only for the agent, at an allowlisted venue, once per id", async () => {
      const { vault, owner, agent, attacker, venue, token, open } = await loadFixture(withVenue);
      await expect(open("a", 100, 3)).to.emit(vault, "OrderOpened").withArgs(oid("a"), venue.target, U(100), 3);
      expect(await token.balanceOf(venue.target)).to.equal(U(1100));
      expect(await token.allowance(vault.target, venue.target)).to.equal(0);
      await expect(open("a", 100, 3)).to.be.revertedWithCustomError(vault, "OrderExists");
      await expect(vault.connect(owner).openOrder(oid("b"), venue.target, U(1), 1, "0x")).to.be.revertedWithCustomError(vault, "NotAgent");
      await expect(vault.connect(agent).openOrder(oid("b"), attacker.address, U(1), 1, "0x")).to.be.revertedWithCustomError(vault, "VenueNotAllowed");
      await expect(vault.connect(agent).setVenue(attacker.address, true)).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(open("c", 5000, 1)).to.be.revertedWithCustomError(vault, "InsufficientBalance");
    });

    it("caps leverage and margin", async () => {
      const { vault, owner, open } = await loadFixture(withVenue);
      await vault.connect(owner).setRules(rules({ maxLeverage: 5, maxMargin: U(300) }));
      await expect(open("a", 300, 20)).to.be.revertedWithCustomError(vault, "OverLeverage");
      await expect(open("a", 300, 0)).to.be.revertedWithCustomError(vault, "OverLeverage");
      await expect(open("a", 301, 5)).to.be.revertedWithCustomError(vault, "OverMargin");
      await expect(open("a", 300, 5)).to.emit(vault, "OrderOpened");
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
