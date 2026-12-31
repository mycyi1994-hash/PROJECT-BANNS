const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { makePasskey, assert } = require("./passkey.cjs");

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
  const [relayer, agent, merchant, attacker] = await ethers.getSigners();
  const passkey = makePasskey();
  const owner = await ethers.deployContract("PasskeyOwner", [passkey.qx, passkey.qy]);
  const token = await ethers.deployContract("MockUSDT");
  const vault = await ethers.deployContract("BannsVault", [token.target, owner.target, agent.address, U(20), U(60)]);
  await token.mint(vault.target, U(1000));
  const { chainId } = await ethers.provider.getNetwork();
  const domain = { name: "BannsVault", version: "1", chainId, verifyingContract: vault.target };
  return { relayer, agent, merchant, attacker, passkey, owner, token, vault, domain };
}

/** Sign one owner call with the passkey, for the owner contract's current nonce. */
/** A deadline far ahead, for calls whose expiry is not what is being tested. */
const FAR = 4102444800;

async function signCall(owner, passkey, target, data, opts, deadline = FAR) {
  const h = await owner.callHash(target, 0, data, await owner.nonce(), deadline);
  return assert(passkey, h, opts);
}

describe("PasskeyOwner", () => {
  it("owns a vault: an owner call goes through with the passkey's assertion, once", async () => {
    const { owner, passkey, vault, relayer } = await loadFixture(deploy);
    const data = vault.interface.encodeFunctionData("setPaused", [true]);
    const auth = await signCall(owner, passkey, vault.target, data);
    await expect(owner.connect(relayer).execute(vault.target, data, FAR, auth)).to.emit(vault, "PausedSet").withArgs(true);
    expect(await vault.paused()).to.equal(true);
    expect(await owner.nonce()).to.equal(1n);
    // The same assertion is for nonce 0 only.
    await expect(owner.execute(vault.target, data, FAR, auth)).to.be.revertedWithCustomError(owner, "BadPasskey");
  });

  it("refuses another key, another call, and an assertion without user verification", async () => {
    const { owner, passkey, vault, attacker } = await loadFixture(deploy);
    const pause = vault.interface.encodeFunctionData("setPaused", [true]);
    const withdraw = vault.interface.encodeFunctionData("withdraw", [attacker.address, U(1000)]);
    await expect(owner.execute(vault.target, withdraw, FAR, await signCall(owner, makePasskey(), vault.target, withdraw))).to.be.revertedWithCustomError(owner, "BadPasskey");
    await expect(owner.execute(vault.target, withdraw, FAR, await signCall(owner, passkey, vault.target, pause))).to.be.revertedWithCustomError(owner, "BadPasskey");
    await expect(owner.execute(attacker.address, pause, FAR, await signCall(owner, passkey, vault.target, pause))).to.be.revertedWithCustomError(owner, "BadPasskey");
    await expect(owner.execute(vault.target, withdraw, FAR, await signCall(owner, passkey, vault.target, withdraw, { flags: 0x01 }))).to.be.revertedWithCustomError(owner, "BadPasskey");
  });

  it("leaves the vault's own owner checks in place: nobody else is the owner", async () => {
    const { vault, relayer, attacker } = await loadFixture(deploy);
    await expect(vault.connect(relayer).setPaused(true)).to.be.revertedWithCustomError(vault, "NotOwner");
    await expect(vault.connect(attacker).withdraw(attacker.address, U(1))).to.be.revertedWithCustomError(vault, "NotOwner");
  });

  it("passes on what the vault says when it refuses the owner's call", async () => {
    const { owner, passkey, vault } = await loadFixture(deploy);
    const data = vault.interface.encodeFunctionData("applyPolicy");
    await expect(owner.execute(vault.target, data, FAR, await signCall(owner, passkey, vault.target, data)))
      .to.be.revertedWithCustomError(owner, "CallFailed")
      .withArgs(vault.interface.encodeErrorResult("NoPendingPolicy"));
    expect(await owner.nonce()).to.equal(0n);
  });

  it("approves a bann through ERC-1271: the agent can pay it, and nothing else", async () => {
    const { owner, passkey, vault, agent, merchant, attacker, token, domain } = await loadFixture(deploy);
    const now = await time.latest();
    const bann = { id: ethers.hexlify(ethers.randomBytes(32)), payee: merchant.address, maxAmount: U(45), validAfter: now, validUntil: now + 600, intentHash: ethers.id("rent") };
    const digest = ethers.TypedDataEncoder.hash(domain, TYPES, bann);
    const auth = assert(passkey, digest);
    const sig = ethers.AbiCoder.defaultAbiCoder().encode(["tuple(bytes32 r, bytes32 s, uint256 challengeIndex, uint256 typeIndex, bytes authenticatorData, string clientDataJSON)"], [auth]);
    expect(await owner.isValidSignature(digest, sig)).to.equal("0x1626ba7e");
    await expect(vault.connect(agent).spendWithBann({ ...bann, payee: attacker.address }, sig, U(45))).to.be.revertedWithCustomError(vault, "BadSignature");
    await expect(vault.connect(agent).spendWithBann(bann, sig, U(45))).to.emit(vault, "BannExecuted");
    expect(await token.balanceOf(merchant.address)).to.equal(U(45));
    // Another digest under the same assertion is not approved; malformed bytes are not either.
    expect(await owner.isValidSignature(ethers.id("other"), sig)).to.equal("0xffffffff");
    await expect(owner.isValidSignature(digest, "0x1234")).to.be.reverted;
  });

  it("refuses a signed call after its deadline", async () => {
    const { owner, passkey, vault } = await loadFixture(deploy);
    const data = vault.interface.encodeFunctionData("setPaused", [true]);
    const soon = (await time.latest()) + 60;
    const auth = await signCall(owner, passkey, vault.target, data, undefined, soon);
    await expect(owner.execute(vault.target, data, soon + 1, auth)).to.be.revertedWithCustomError(owner, "BadPasskey");
    await time.increase(120);
    await expect(owner.execute(vault.target, data, soon, auth)).to.be.revertedWithCustomError(owner, "Expired");
  });

  it("replaces its passkey only through a call the current passkey signed", async () => {
    const { owner, passkey, vault, attacker } = await loadFixture(deploy);
    const next = makePasskey();
    await expect(owner.connect(attacker).setPasskey(next.qx, next.qy)).to.be.revertedWithCustomError(owner, "NotSelf");
    const rotate = owner.interface.encodeFunctionData("setPasskey", [next.qx, next.qy]);
    await expect(owner.execute(owner.target, rotate, FAR, await signCall(owner, passkey, owner.target, rotate)))
      .to.emit(owner, "PasskeySet").withArgs(next.qx, next.qy);
    const pause = vault.interface.encodeFunctionData("setPaused", [true]);
    await expect(owner.execute(vault.target, pause, FAR, await signCall(owner, passkey, vault.target, pause))).to.be.revertedWithCustomError(owner, "BadPasskey");
    await expect(owner.execute(vault.target, pause, FAR, await signCall(owner, next, vault.target, pause))).to.emit(vault, "PausedSet");
  });
});
