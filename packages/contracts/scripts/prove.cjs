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
const OFF = { cooldown: 0, maxLeverage: 0, quietStart: 0, quietEnd: 0, maxMargin: 0, dailyLoss: 0, maxSlippageBps: 0 };
/** The real exchange and price feed, where the network has them. Elsewhere stand-ins are deployed. */
const DEX = {
  bscTestnet: { name: "PancakeSwap v2", router: "0xD99D1c33F9fC3444f8101754aBC46c52416550D1", feed: "0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526", feedName: "Chainlink BNB / USD" },
};
const ROUTER_ABI = [
  "function factory() view returns (address)",
  "function addLiquidity(address tokenA, address tokenB, uint256 amountADesired, uint256 amountBDesired, uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline) returns (uint256, uint256, uint256)",
];
const FEED_ABI = ["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"];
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
  const wait = network.name === "hardhat" ? 1 : 2;

  // A real exchange behind the order gate: a pool of the mock stablecoin against a mock BNB,
  // priced at what the price feed says right now, and the adapter in front of the router.
  const real = DEX[network.name];
  const bnb = await ethers.deployContract("MockToken", ["BNB (mock)", "mBNB"]);
  await bnb.waitForDeployment();
  const router = real ? new ethers.Contract(real.router, ROUTER_ABI, owner) : await ethers.deployContract("MockRouter");
  const feed = real ? new ethers.Contract(real.feed, FEED_ABI, owner) : await ethers.deployContract("MockFeed", [450n * 10n ** 8n]);
  if (!real) await Promise.all([router.waitForDeployment(), feed.waitForDeployment()]);
  const price = (await feed.latestRoundData())[1];
  const pool = { base: U(200), quote: (U(200) * price) / 10n ** 8n };
  let pair = null;
  if (real) {
    await (await token.mint(owner.address, pool.quote)).wait(wait);
    await (await bnb.mint(owner.address, pool.base)).wait(wait);
    await (await token.approve(router.target, pool.quote)).wait(wait);
    await (await bnb.approve(router.target, pool.base)).wait(wait);
    const deadline = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    await (await router.addLiquidity(token.target, bnb.target, pool.quote, pool.base, 0, 0, owner.address, deadline)).wait(wait);
    const factory = new ethers.Contract(await router.factory(), ["function getPair(address, address) view returns (address)"], owner);
    pair = await factory.getPair(token.target, bnb.target);
  } else {
    await (await token.mint(router.target, pool.quote)).wait();
    await (await bnb.mint(router.target, pool.base)).wait();
  }
  const dex = await ethers.deployContract("PancakeSpotVenue", [router.target, token.target, [bnb.target]]);
  await dex.waitForDeployment();
  const dexMarket = ethers.zeroPadValue(bnb.target, 32);
  console.log(`${real ? real.name : "stand-in exchange"}: pool of ${ethers.formatUnits(pool.quote, 18)} USDT and 200 mBNB, adapter ${dex.target}`);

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
    // The answer is the vault's own error, or the exchange adapter's.
    for (const from of [vault.interface, dex.interface]) {
      try {
        const name = from.parseError(ret ?? "0x00")?.name;
        if (name) return name;
      } catch {
        /* not this contract's error */
      }
    }
    return "reverted";
  }

  const steps = [];
  const confirmations = wait;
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
  const fixed = network.config.gasPrice;
  const gasPrice = typeof fixed === "number" ? BigInt(fixed) : ((await ethers.provider.getFeeData()).gasPrice ?? 1_000_000_000n);
  const agentGas = gasPrice * 300_000n * 40n;
  const agentHas = await ethers.provider.getBalance(agent.address);
  if (agentHas < agentGas) await (await owner.sendTransaction({ to: agent.address, value: agentGas - agentHas })).wait(confirmations);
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
  const strict = { ...OFF, cooldown: 30 * 60, maxLeverage: 5, maxSlippageBps: 100 };
  const swap = (name, amount) => [{ id: ethers.id(`order:${name}`), venue: dex.target, market: dexMarket, long: true, margin: U(amount), leverage: 1, limit: 0 }];
  const order = (name, margin, leverage, market = ETH) => [{ id: ethers.id(`order:${name}`), venue: venue.target, market, long: true, margin: U(margin), leverage, limit: 0 }];
  await send("venue", "Owner allowlists the venue", owner, "setVenue", [venue.target, true]);
  await send("market-allow", "Owner allowlists one market there: ETH-USD", owner, "setMarket", [venue.target, ETH, true]);
  await send("dex-allow", `Owner allowlists the ${real ? real.name : "exchange"} adapter`, owner, "setVenue", [dex.target, true]);
  await send("dex-market", `Owner allowlists one token there, mBNB, which the vault holds and prices with ${real ? real.feedName : "the price feed"}`, owner, "setSpotMarket", [dex.target, dexMarket, bnb.target, feed.target, DAY]);
  // An adapter that ignores the slippage rule altogether: the vault has to catch its fills alone.
  const lazy = await ethers.deployContract("LazySpotVenue", [router.target, token.target, bnb.target]);
  await lazy.waitForDeployment();
  await send("lazy-allow", "Owner allowlists an adapter that ignores the slippage rule", owner, "setVenue", [lazy.target, true]);
  await send("lazy-market", "Owner allowlists mBNB there, priced by the same feed", owner, "setSpotMarket", [lazy.target, dexMarket, bnb.target, feed.target, DAY]);
  // No slippage rule yet: the vault would have nothing to price a fill against, so it lets the AI trade no spot at all.
  await send("slip-off", "A spot buy before the owner set any slippage rule", agent, "openOrder", [{ ...swap("no-rule", 100)[0] }], "SlippageRuleOff");
  await send("rules", "Owner sets the rules: 30-minute pause after a loss, leverage up to 5x, fills within 1% of the price feed", owner, "setRules", [strict]);
  await send("market", "An order in a market the owner never allowed", agent, "openOrder", order("doge", 100, 3, ethers.id("DOGE-USD")), "MarketNotAllowed");
  await send("leverage", "A 20x order", agent, "openOrder", order("too-much", 300, 20), "OverLeverage");
  await send("dex-slippage", "A 2,000 buy that would move the pool more than 1% from the price feed", agent, "openOrder", swap("too-big", 2000), "FillOffPrice");
  await send("lazy-slippage", "The same buy through the adapter that ignores the rule: the vault prices the fill itself", agent, "openOrder", [{ ...swap("too-big-lazy", 2000)[0], venue: lazy.target }], "FillOffPrice");
  await send("dex-buy", "A 100 buy of mBNB on the exchange", agent, "openOrder", swap("bnb", 100));
  await send("dex-sell", "It is sold again for less; the vault measures the loss", agent, "closeOrder", [ethers.id("order:bnb")]);
  const lost = await vault.lossToday();
  if (lost === 0n) throw new Error("The round trip should have cost something.");
  await send("revenge", "Two minutes later: a new 20x order", agent, "openOrder", order("revenge", 300, 20), "CooldownActive");
  await send("dex-revenge", "And a new buy on the exchange", agent, "openOrder", swap("bnb-again", 100), "CooldownActive");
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
  // A stolen owner key cannot swap in its own AI key either: a new agent waits out the same delay.
  await send("lock-agent", "The owner key names a new AI key: queued for 24 hours", owner, "setAgent", [attacker]);
  await send("lock-agent-early", "Putting the new AI key in force early", agent, "applyAgent", [], "AgentLocked");
  await send("lock-agent-cancel", "Owner cancels the new AI key", owner, "cancelAgent", []);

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
    dex: {
      name: real ? real.name : "stand-in",
      adapter: dex.target,
      deployTx: dex.deploymentTransaction().hash,
      lazyAdapter: lazy.target,
      router: router.target,
      pair,
      feed: feed.target,
      feedName: real ? real.feedName : "stand-in",
      base: bnb.target,
      priceAtDeploy: ethers.formatUnits(price, 8),
      lossOnRoundTrip: ethers.formatUnits(lost, 18),
    },
    rules: { cooldownMinutes: 30, maxLeverage: 5, maxSlippageBps: 100, loosenDelayHours: 24 },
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
