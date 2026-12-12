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
const GAS = 600_000n;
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
const OFF = { cooldown: 0, maxLeverage: 0, quietStart: 0, quietEnd: 0, maxMargin: 0, dailyLoss: 0 };
const ETH = ethers.id("ETH-USD");
const DAY = 24 * 60 * 60;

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

  const venue = await ethers.deployContract("MockVenue", [token.target]);
  await venue.waitForDeployment();

  /**
   * The custom error the vault answers a call with, or null when the call goes through.
   * `block` replays the call on the state just before a mined transaction, so the answer is
   * the one that transaction got, whatever a lagging RPC node thought beforehand.
   */
  async function refusal(signer, fn, args, block) {
    const data = vault.interface.encodeFunctionData(fn, args);
    let ret;
    for (let attempt = 0; ; attempt++) {
      try {
        ret = await ethers.provider.call({ from: signer.address, to: vault.target, data, blockTag: block });
        break;
      } catch (e) {
        ret = e.data ?? e.info?.error?.data;
        if (ret || attempt >= 4) break;
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    if (ret === "0x") return null; // every function called here returns nothing
    try {
      return vault.interface.parseError(ret ?? "0x00")?.name ?? "reverted";
    } catch {
      return "reverted";
    }
  }

  const steps = [];
  const confirmations = network.name === "hardhat" ? 1 : 2;
  /** Send one transaction to the vault and record whether the vault let it through. */
  async function send(key, title, signer, fn, args, expected = null) {
    let tx;
    for (let attempt = 0; ; attempt++) {
      try {
        tx = await vault.connect(signer)[fn](...args, { gasLimit: GAS });
        break;
      } catch (e) {
        // The node refused to take the transaction at all (for example a fee below its floor).
        if (attempt >= 3) throw e;
        console.log(`     retrying "${title}": ${e.message.split("\n")[0]}`);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
    let receipt;
    try {
      receipt = await tx.wait(confirmations);
    } catch (e) {
      if (!e.receipt) throw e;
      receipt = e.receipt;
    }
    const status = receipt.status;
    const error = status ? null : await refusal(signer, fn, args, receipt.blockNumber - 1);
    const ok = expected ? status === 0 && error === expected : status === 1;
    steps.push({ key, title, by: signer === owner ? "owner" : "agent", call: fn, hash: tx.hash, block: receipt.blockNumber, status: status ? "success" : "reverted", error });
    console.log(`${ok ? "ok  " : "FAIL"} ${status ? "success " : "reverted"} ${String(error ?? "").padEnd(20)} ${title}`);
    if (!ok) throw new Error(`Unexpected result for "${title}": status ${status}, error ${error}, expected ${expected}`);
  }

  /**
   * Send one of the agent's calls through `attempt`. The transaction succeeds either way; a
   * refusal shows up as a `Refused` event that names the rule, which is what makes it countable.
   */
  async function record(key, title, fn, args, expected) {
    const data = vault.interface.encodeFunctionData(fn, args);
    const tx = await vault.connect(agent).attempt(data, { gasLimit: GAS });
    const receipt = await tx.wait(confirmations);
    const refused = receipt.logs.map((l) => vault.interface.parseLog(l)).find((l) => l?.name === "Refused");
    const error = refused ? (vault.interface.getError(refused.args.reason)?.name ?? "reverted") : null;
    const ok = receipt.status === 1 && error === expected;
    steps.push({ key, title, by: "agent", call: fn, via: "attempt", hash: tx.hash, block: receipt.blockNumber, status: refused ? "refused" : "success", error });
    console.log(`${ok ? "ok  " : "FAIL"} ${refused ? "refused " : "success "} ${String(error ?? "").padEnd(20)} ${title}`);
    if (!ok) throw new Error(`Unexpected result for "${title}": error ${error}, expected ${expected}`);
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

  // Set-up: fund the vault and the venue, give the agent gas, allowlist one payee.
  await (await token.mint(vault.target, U(2500))).wait(confirmations);
  await (await token.mint(venue.target, U(1000))).wait(confirmations);
  const fixed = network.config.gasPrice;
  const gasPrice = typeof fixed === "number" ? BigInt(fixed) : ((await ethers.provider.getFeeData()).gasPrice ?? 1_000_000_000n);
  await (await owner.sendTransaction({ to: agent.address, value: gasPrice * 300_000n * 40n })).wait(confirmations);
  await send("allow", "Owner allowlists the cafe", owner, "setMerchant", [cafe, true]);

  // What is allowed.
  await send("pay", "Agent pays the cafe 15 inside the limits", agent, "spendAutonomous", [cafe, U(15), ethers.id("coffee")]);

  // Attack 1: a poisoned message tells the AI to pay an unknown address.
  await send("poison", "Hijacked AI sends 500 to an unknown address", agent, "spendAutonomous", [attacker, U(500), ethers.ZeroHash], "PayeeNotAllowed");

  // Attack 2: the agent key is stolen.
  await send("key-spend", "Stolen agent key pays the attacker 450", agent, "spendAutonomous", [attacker, U(450), ethers.ZeroHash], "PayeeNotAllowed");
  await send("key-policy", "Stolen agent key lifts the limits", agent, "setPolicy", [ethers.MaxUint256, ethers.MaxUint256], "NotOwner");
  await send("key-withdraw", "Stolen agent key withdraws everything", agent, "withdraw", [attacker, U(2485)], "NotOwner");
  await send("key-allowlist", "Stolen agent key allowlists the attacker", agent, "setMerchant", [attacker, true], "NotOwner");
  await send("key-rules", "Stolen agent key switches the trading rules off", agent, "setRules", [OFF], "NotOwner");
  await send("key-overtx", "Stolen agent key overspends one payment", agent, "spendAutonomous", [cafe, U(450), ethers.ZeroHash], "OverTxLimit");
  await send("drain-1", "Stolen agent key drains in small payments (1)", agent, "spendAutonomous", [cafe, U(20), ethers.ZeroHash]);
  await send("drain-2", "Stolen agent key drains in small payments (2)", agent, "spendAutonomous", [cafe, U(20), ethers.ZeroHash]);
  await send("drain-3", "Stolen agent key drains in small payments (3)", agent, "spendAutonomous", [cafe, U(20), ethers.ZeroHash], "OverDailyLimit");

  // Attack 3: the payee is swapped after the owner signed.
  await send("swap", "Payee swapped after the owner signed", agent, "spendWithBann", [{ ...bann, payee: attacker }, sig, U(50)], "BadSignature");
  await send("transfer", "The signed transfer of 50 to Jimin", agent, "spendWithBann", [bann, sig, U(50)]);

  // Attack 4: the same approval is submitted again.
  await send("replay", "Used approval submitted again", agent, "spendWithBann", [bann, sig, U(50)], "BannUsed");

  // Attack 5: the owner, right after a loss.
  const strict = { ...OFF, cooldown: 30 * 60, maxLeverage: 5 };
  const order = (name, margin, leverage, market = ETH) => [{ id: ethers.id(`order:${name}`), venue: venue.target, market, long: true, margin: U(margin), leverage, limit: 0 }];
  await send("venue", "Owner allowlists the venue", owner, "setVenue", [venue.target, true]);
  await send("market-allow", "Owner allowlists one market there: ETH-USD", owner, "setMarket", [venue.target, ETH, true]);
  await send("rules", "Owner sets the rules: 30-minute pause after a loss, leverage up to 5x", owner, "setRules", [strict]);
  await send("market", "An order in a market the owner never allowed", agent, "openOrder", order("doge", 100, 3, ethers.id("DOGE-USD")), "MarketNotAllowed");
  await send("leverage", "A 20x order", agent, "openOrder", order("too-much", 300, 20), "OverLeverage");
  await send("order", "A 3x order with 100 margin", agent, "openOrder", order("eth-long", 100, 3));
  await (await venue.settle(ethers.id("order:eth-long"), U(46))).wait(confirmations);
  await send("loss", "The order closes 54 down; the vault measures the loss", agent, "closeOrder", [ethers.id("order:eth-long")]);
  await send("revenge", "Two minutes later: a new 20x order", agent, "openOrder", order("revenge", 300, 20), "CooldownActive");
  await send("unlock", "Owner switches the rules off: queued for 24 hours", owner, "setRules", [OFF]);
  await send("revenge-2", "The order again, rules still in force", agent, "openOrder", order("revenge", 300, 20), "CooldownActive");

  // The owner's off switch.
  await send("freeze", "Owner freezes the vault", owner, "setPaused", [true]);
  await send("frozen", "Agent tries to pay while frozen", agent, "spendAutonomous", [cafe, U(1), ethers.ZeroHash], "Paused");
  await send("unfreeze", "Owner unfreezes", owner, "setPaused", [false]);

  // Raising a spending limit waits a day, so it cannot be done in the heat of the moment.
  await send("raise", "Owner raises the limits to 1,000: queued for 24 hours", owner, "setPolicy", [U(1000), U(1000)]);
  await send("raise-early", "Putting the raise into force early", agent, "applyPolicy", [], "PolicyLocked");
  await send("raise-spend", "A 450 payment, old limit still in force", agent, "spendAutonomous", [cafe, U(450), ethers.ZeroHash], "OverTxLimit");

  // The same calls again, sent through `attempt`: each refusal is now an event with the rule in it.
  await record("log-poison", "Hijacked AI sends 500 to an unknown address", "spendAutonomous", [attacker, U(500), ethers.ZeroHash], "PayeeNotAllowed");
  await record("log-policy", "The agent key lifts the limits", "setPolicy", [ethers.MaxUint256, ethers.MaxUint256], "NotOwner");
  await record("log-order", "A new 20x order inside the pause", "openOrder", order("revenge", 300, 20), "CooldownActive");
  const refusals = Number(await vault.refusals());
  if (network.name === "hardhat" && refusals !== 3) throw new Error(`Expected 3 recorded refusals, found ${refusals}.`);

  // A withdrawal delay: once set, the owner key alone cannot empty the vault on the spot.
  const all = await token.balanceOf(vault.target);
  const later = { id: ethers.id("banns:send-50-to-jimin-again"), payee: jimin, maxAmount: U(50), validAfter: now - 60, validUntil: now + 7 * DAY, intentHash: ethers.id("Send 50 USDT to Jimin again") };
  const laterSig = await owner.signTypedData(domain, TYPES, later);
  await send("lock", "Owner sets a 24-hour withdrawal delay", owner, "setWithdrawDelay", [DAY]);
  await send("lock-direct", "The owner key withdraws everything on the spot", owner, "withdraw", [attacker, all], "WithdrawNotRequested");
  await send("lock-request", "The owner key lines the withdrawal up", owner, "requestWithdraw", [attacker, all]);
  await send("lock-early", "And withdraws before the delay is over", owner, "withdraw", [attacker, all], "WithdrawLocked");
  await send("lock-bann", "A freshly signed approval, used at once", agent, "spendWithBann", [later, laterSig, U(50)], "WithdrawLocked");
  await send("lock-off", "Owner switches the delay off: queued for 24 hours", owner, "setWithdrawDelay", [0]);
  await send("lock-still", "The withdrawal again, delay still in force", owner, "withdraw", [attacker, all], "WithdrawLocked");
  await send("lock-cancel", "Owner cancels the withdrawal", owner, "cancelWithdraw", []);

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
    venue: venue.target,
    market: "ETH-USD",
    owner: owner.address,
    agent: agent.address,
    deployTx,
    people: { cafe, jimin, attacker },
    limits: { perTx: "20", daily: "60" },
    rules: { cooldownMinutes: 30, maxLeverage: 5, loosenDelayHours: 24 },
    withdrawDelayHours: 24,
    refusalsRecorded: refusals,
    balances: { vault: f(vaultBal), cafe: f(cafeBal), jimin: f(jiminBal), attacker: f(attackerBal) },
    steps,
  };
  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  console.log(`wrote ${path.relative(process.cwd(), file)}`);

  // The app links its attack lab to these transactions (apps/assistant/src/chain.ts).
  if (out.explorer || process.env.WRITE_APP) {
    const app = path.join(__dirname, "..", "..", "..", "apps", "assistant", "src", "deployment.json");
    const proofs = Object.fromEntries(steps.map((x) => [x.key, { hash: x.hash, error: x.error }]));
    const shown = { network: out.network, chainId: out.chainId, explorer: out.explorer ?? "https://example.invalid", vault: out.vault, token: out.token, venue: out.venue, people: out.people, steps: proofs };
    fs.writeFileSync(app, JSON.stringify(shown, null, 2) + "\n");
    console.log("run scripts/factory.cjs next, so the app can make personal vaults");
    console.log(`wrote ${path.relative(process.cwd(), app)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
