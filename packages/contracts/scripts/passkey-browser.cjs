// A real browser passkey owns a vault, end to end, on the in-process Hardhat network.
//
// Chromium's virtual authenticator (the WebAuthn test API that stands in for Face ID or a
// fingerprint) makes a passkey through navigator.credentials.create. Its public key goes into a
// PasskeyOwner, which owns a BannsVault. The browser then signs, through navigator.credentials.get:
//   1. an owner call (freeze the vault), sent by an unrelated relayer;
//   2. a bann (pay 45 to a merchant), which the agent spends through ERC-1271.
// The same assertion cannot be used twice, and a bann sent elsewhere is refused.
//
//   npx hardhat run scripts/passkey-browser.cjs
//   AGENT_KEY=0x... npx hardhat run scripts/passkey-browser.cjs --network bscTestnet
// On the testnet the P-256 check runs in BNB Chain's secp256r1 precompile, and the addresses and
// transaction hashes are written to deployments/passkey-bscTestnet.json.
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { ethers, network } = require("hardhat");
const { chromium } = require("playwright");
const { toAuth, derToRaw } = require("../test/passkey.cjs");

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
const AUTH = "tuple(bytes32 r, bytes32 s, uint256 challengeIndex, uint256 typeIndex, bytes authenticatorData, string clientDataJSON)";

/** Read until the value is what was expected: public testnet RPCs are load-balanced and can lag a block or two. */
async function eventually(read, want, tries = 20) {
  let v;
  for (let i = 0; i < tries; i++) {
    v = await read().catch(() => undefined);
    if (v === want) return v;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return v;
}

function check(ok, what) {
  console.log(`${ok ? "ok " : "BAD"} ${what}`);
  if (!ok) process.exitCode = 1;
}

async function main() {
  const server = http.createServer((_, res) => res.end("<!doctype html><title>passkey</title>")).listen(0, "localhost");
  await new Promise((r) => server.once("listening", r));
  const origin = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(origin);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });

    // 1. The passkey is made in the browser; only its public key leaves it.
    const made = await page.evaluate(async () => {
      const c = await navigator.credentials.create({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          rp: { id: "localhost", name: "Banns" },
          user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "owner", displayName: "Owner" },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          authenticatorSelection: { residentKey: "required", userVerification: "required" },
        },
      });
      return { id: [...new Uint8Array(c.rawId)], spki: [...new Uint8Array(c.response.getPublicKey())], alg: c.response.getPublicKeyAlgorithm() };
    });
    const point = Buffer.from(made.spki).subarray(-65);
    check(made.alg === -7 && point[0] === 4, "browser made a P-256 passkey");
    const qx = ethers.hexlify(point.subarray(1, 33));
    const qy = ethers.hexlify(point.subarray(33, 65));

    const sign = async (challenge) => {
      const a = await page.evaluate(
        async ({ challenge, id }) => {
          const c = await navigator.credentials.get({
            publicKey: { challenge: new Uint8Array(challenge), rpId: "localhost", allowCredentials: [{ type: "public-key", id: new Uint8Array(id) }], userVerification: "required" },
          });
          const r = c.response;
          return { authenticatorData: [...new Uint8Array(r.authenticatorData)], clientDataJSON: [...new Uint8Array(r.clientDataJSON)], signature: [...new Uint8Array(r.signature)] };
        },
        { challenge: [...ethers.getBytes(challenge)], id: made.id },
      );
      return toAuth(Buffer.from(a.authenticatorData), Buffer.from(a.clientDataJSON), derToRaw(a.signature));
    };

    const live = network.name !== "hardhat";
    const signers = await ethers.getSigners();
    const relayer = signers[0];
    const agent = live ? new ethers.Wallet(process.env.AGENT_KEY, ethers.provider) : signers[1];
    const merchant = live ? ethers.Wallet.createRandom() : signers[2];
    const attacker = live ? ethers.Wallet.createRandom() : signers[3];
    const txs = {};
    const { chainId } = await ethers.provider.getNetwork();
    // Worked out here rather than read back, so a lagging node cannot hand over a stale nonce.
    let nonce = 0n;
    // Each signed call is good for an hour.
    const deadline = Math.floor(Date.now() / 1000) + 3600;
    const callHash = (target, data) =>
      ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "address", "address", "uint256", "bytes32", "uint256", "uint64"], [chainId, owner.target, target, 0, ethers.keccak256(data), nonce, deadline]));
    const owner = await (await ethers.deployContract("PasskeyOwner", [qx, qy])).waitForDeployment();
    const token = await (await ethers.deployContract("MockUSDT")).waitForDeployment();
    const vault = await (await ethers.deployContract("BannsVault", [token.target, owner.target, agent.address, U(20), U(60)])).waitForDeployment();
    await (await token.mint(vault.target, U(1000))).wait();
    await eventually(() => vault.owner(), owner.target);

    // 2. An owner call, signed in the browser, sent by someone else.
    const freeze = vault.interface.encodeFunctionData("setPaused", [true]);
    check((await eventually(() => owner.callHash(vault.target, 0, freeze, nonce, deadline), callHash(vault.target, freeze))) === callHash(vault.target, freeze), "the contract's call hash matches the one worked out here");
    const auth = await sign(callHash(vault.target, freeze));
    check(JSON.parse(auth.clientDataJSON).origin === origin, `assertion came from ${origin}`);
    const receipt = await (await owner.connect(relayer).execute(vault.target, freeze, deadline, auth)).wait();
    txs.freeze = receipt.hash;
    nonce += 1n;
    check((await eventually(() => vault.paused(), true)) === true, `vault frozen by the browser passkey (gas ${receipt.gasUsed})`);
    const again = await owner.execute.staticCall(vault.target, freeze, deadline, auth).then(() => false, (e) => /BadPasskey/.test(e.message) || e.data === owner.interface.getError("BadPasskey").selector);
    check(again, "the same assertion is refused the second time");
    const unfreeze = vault.interface.encodeFunctionData("setPaused", [false]);
    await eventually(() => owner.nonce(), nonce);
    txs.unfreeze = (await (await owner.execute(vault.target, unfreeze, deadline, await sign(callHash(vault.target, unfreeze)))).wait()).hash;
    nonce += 1n;
    check((await eventually(() => vault.paused(), false)) === false, "and a fresh one lifts the freeze");

    // 3. A bann approved with the passkey, spent by the agent.
    const now = (await ethers.provider.getBlock("latest")).timestamp - 60;
    const bann = { id: ethers.hexlify(ethers.randomBytes(32)), payee: merchant.address, maxAmount: U(45), validAfter: now, validUntil: now + 600, intentHash: ethers.id("Pay the merchant 45") };
    const digest = ethers.TypedDataEncoder.hash({ name: "BannsVault", version: "1", chainId, verifyingContract: vault.target }, TYPES, bann);
    const sig = ethers.AbiCoder.defaultAbiCoder().encode([AUTH], [await sign(digest)]);
    const swapped = await vault.connect(agent).spendWithBann.staticCall({ ...bann, payee: attacker.address }, sig, U(45)).then(() => false, (e) => e.data === vault.interface.getError("BadSignature").selector);
    check(swapped, "the bann sent to another payee is refused");
    txs.bann = (await (await vault.connect(agent).spendWithBann(bann, sig, U(45))).wait()).hash;
    check((await eventually(() => token.balanceOf(merchant.address), U(45))) === U(45), "the agent paid the bann the passkey approved");
    if (live) {
      const out = { network: network.name, chainId: Number(chainId), passkeyOwner: owner.target, deployTx: owner.deploymentTransaction()?.hash, vault: vault.target, token: token.target, qx, qy, txs };
      fs.writeFileSync(path.join(__dirname, "..", "deployments", `passkey-${network.name}.json`), JSON.stringify(out, null, 2) + "\n");
      console.log(JSON.stringify(out, null, 2));
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
