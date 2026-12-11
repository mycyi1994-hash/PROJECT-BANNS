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
