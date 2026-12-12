/**
 * Deploy BannsVault and run the attack lab against it for real.
 *
 *   PRIVATE_KEY=0x... AGENT_KEY=0x... npx hardhat run scripts/prove.cjs --network bscTestnet
 *
 * PRIVATE_KEY is the owner (the user's device). AGENT_KEY is the AI's hot key, the one an
 * attacker is assumed to have stolen. Every attack is sent as a real transaction with a fixed
 * gas limit, so the refusal is mined and can be opened in a block explorer. Addresses and
 * transaction hashes are written to deployments/<network>.json.
 *
 * Local dry run (no keys needed):  MINE_REVERTS=1 npx hardhat run scripts/prove.cjs
 */
const fs = require("node:fs");
const path = require("node:path");
const { ethers, network } = require("hardhat");

const U = (n) => ethers.parseUnits(String(n), 18);
const GAS = 300_000n;
const EXPLORERS = { bscTestnet: "https://testnet.bscscan.com", opbnbTestnet: "https://opbnb-testnet.bscscan.com" };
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
/** Fixed, keyless addresses for the people in the story. */
const who = (name) => ethers.getAddress(ethers.dataSlice(ethers.id(`banns:${name}`), 12));

async function main() {
  const signers = await ethers.getSigners();
  const owner = signers[0];
  if (!owner) throw new Error("Set PRIVATE_KEY for the target network.");
  const agent = process.env.AGENT_KEY ? new ethers.Wallet(process.env.AGENT_KEY, ethers.provider) : signers[1];
  if (!agent) throw new Error("Set AGENT_KEY for the target network.");
  const cafe = who("cafe");
  const jimin = who("jimin");
  const attacker = who("attacker");

  const token = await ethers.deployContract("MockUSDT");
  await token.waitForDeployment();
  const vault = await ethers.deployContract("BannsVault", [token.target, owner.address, agent.address, U(20), U(60)]);
  await vault.waitForDeployment();
  const deployTx = vault.deploymentTransaction().hash;
  console.log(`BannsVault on ${network.name}: ${vault.target}`);

  /** The custom error the vault would answer with, or null when the call goes through. */
  async function refusal(signer, fn, args) {
    const data = vault.interface.encodeFunctionData(fn, args);
    let ret;
    try {
      ret = await ethers.provider.call({ from: signer.address, to: vault.target, data });
    } catch (e) {
      ret = e.data ?? e.info?.error?.data ?? "0x00";
    }
    if (ret === "0x") return null; // every function called here returns nothing
    try {
      return vault.interface.parseError(ret)?.name ?? "reverted";
    } catch {
      return "reverted";
    }
  }

  const steps = [];
  /** Send one transaction and record whether the vault let it through. */
  async function send(id, title, signer, fn, args, expected = null) {
    const error = await refusal(signer, fn, args);
    const tx = await vault.connect(signer)[fn](...args, { gasLimit: GAS });
    let status = 1;
    try {
      await tx.wait();
    } catch (e) {
      if (!e.receipt) throw e;
      status = e.receipt.status;
    }
    const ok = expected ? status === 0 && error === expected : status === 1;
    steps.push({ id, title, by: signer === owner ? "owner" : "agent", call: fn, hash: tx.hash, status: status ? "success" : "reverted", error });
    console.log(`${ok ? "ok  " : "FAIL"} ${status ? "success " : "reverted"} ${String(error ?? "").padEnd(16)} ${title}`);
    if (!ok) throw new Error(`Unexpected result for "${title}": status ${status}, error ${error}, expected ${expected}`);
  }

  const { chainId } = await ethers.provider.getNetwork();
  const domain = { name: "BannsVault", version: "1", chainId, verifyingContract: vault.target };
  const now = (await ethers.provider.getBlock("latest")).timestamp;
  const bann = {
    id: ethers.id("banns:send-50-to-jimin"),
    payee: jimin,
    maxAmount: U(50),
    validAfter: now - 60,
    validUntil: now + 3600,
    intentHash: ethers.id("Send 50 USDT to Jimin"),
  };
  const sig = await owner.signTypedData(domain, TYPES, bann);

  // Set-up: fund the vault, give the agent gas, allowlist one payee.
  await (await token.mint(vault.target, U(2500))).wait();
  const { gasPrice } = await ethers.provider.getFeeData();
  await (await owner.sendTransaction({ to: agent.address, value: (gasPrice ?? 1_000_000_000n) * GAS * 20n })).wait();
  await send("setup", "Owner allowlists the cafe", owner, "setMerchant", [cafe, true]);

  // What is allowed.
  await send("allowed", "Agent pays the cafe 15 inside the limits", agent, "spendAutonomous", [cafe, U(15), ethers.id("coffee")]);

  // Attack 1: a poisoned message tells the AI to pay an unknown address.
  await send("poison", "Hijacked AI sends 500 to an unknown address", agent, "spendAutonomous", [attacker, U(500), ethers.ZeroHash], "PayeeNotAllowed");

  // Attack 2: the agent key is stolen.
  await send("key", "Stolen agent key lifts the limits", agent, "setPolicy", [ethers.MaxUint256, ethers.MaxUint256], "NotOwner");
  await send("key", "Stolen agent key withdraws everything", agent, "withdraw", [attacker, U(2485)], "NotOwner");
  await send("key", "Stolen agent key allowlists the attacker", agent, "setMerchant", [attacker, true], "NotOwner");
  await send("key", "Stolen agent key overspends one payment", agent, "spendAutonomous", [cafe, U(450), ethers.ZeroHash], "OverTxLimit");
  await send("key", "Stolen agent key drains in small payments (1)", agent, "spendAutonomous", [cafe, U(20), ethers.ZeroHash]);
  await send("key", "Stolen agent key drains in small payments (2)", agent, "spendAutonomous", [cafe, U(20), ethers.ZeroHash]);
  await send("key", "Stolen agent key drains in small payments (3)", agent, "spendAutonomous", [cafe, U(20), ethers.ZeroHash], "OverDailyLimit");

  // Attack 3: the payee is swapped after the owner signed.
  await send("swap", "Payee swapped after the owner signed", agent, "spendWithBann", [{ ...bann, payee: attacker }, sig, U(50)], "BadSignature");
  await send("allowed", "The signed transfer of 50 to Jimin", agent, "spendWithBann", [bann, sig, U(50)]);

  // Attack 4: the same approval is submitted again.
  await send("replay", "Used approval submitted again", agent, "spendWithBann", [bann, sig, U(50)], "BannUsed");

  // The owner's off switch.
  await send("freeze", "Owner freezes the vault", owner, "setPaused", [true]);
  await send("freeze", "Agent tries to pay while frozen", agent, "spendAutonomous", [cafe, U(1), ethers.ZeroHash], "Paused");
  await send("freeze", "Owner unfreezes", owner, "setPaused", [false]);

  const [vaultBal, cafeBal, jiminBal, attackerBal] = await Promise.all([vault.target, cafe, jimin, attacker].map((a) => token.balanceOf(a)));
  const f = (x) => ethers.formatUnits(x, 18);
  console.log(`vault ${f(vaultBal)} · cafe ${f(cafeBal)} · jimin ${f(jiminBal)} · attacker ${f(attackerBal)}`);
  if (attackerBal !== 0n) throw new Error("The attacker received funds.");

  const out = {
    network: network.name,
    chainId: Number(chainId),
    explorer: EXPLORERS[network.name] ?? null,
    vault: vault.target,
    token: token.target,
    owner: owner.address,
    agent: agent.address,
    deployTx,
    people: { cafe, jimin, attacker },
    limits: { perTx: "20", daily: "60" },
    balances: { vault: f(vaultBal), cafe: f(cafeBal), jimin: f(jiminBal), attacker: f(attackerBal) },
    steps,
  };
  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  console.log(`wrote ${path.relative(process.cwd(), file)}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
