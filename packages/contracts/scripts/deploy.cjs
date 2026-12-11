/**
 * Deploy BannsVault to BNB Smart Chain testnet (or opBNB testnet).
 *
 *   PRIVATE_KEY=0x... OWNER_ADDRESS=0x... AGENT_ADDRESS=0x... \
 *   npx hardhat run scripts/deploy.cjs --network bscTestnet
 *
 * USDT_ADDRESS: BEP-20 stablecoin to use. If unset, a MockUSDT is deployed and 2,500 is
 * minted into the vault so the demo flows can run end to end.
 */
const { ethers, network } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("Set PRIVATE_KEY for the target network.");
  const owner = process.env.OWNER_ADDRESS || deployer.address;
  const agent = process.env.AGENT_ADDRESS || deployer.address;
  const perTx = ethers.parseUnits(process.env.PER_TX_LIMIT || "20", 18);
  const daily = ethers.parseUnits(process.env.DAILY_LIMIT || "60", 18);

  let tokenAddress = process.env.USDT_ADDRESS;
  let mock;
  if (!tokenAddress) {
    mock = await ethers.deployContract("MockUSDT");
    await mock.waitForDeployment();
    tokenAddress = mock.target;
    console.log(`MockUSDT deployed: ${tokenAddress}`);
  }

  const vault = await ethers.deployContract("BannsVault", [tokenAddress, owner, agent, perTx, daily]);
  await vault.waitForDeployment();
  console.log(`BannsVault deployed on ${network.name}: ${vault.target}`);
  console.log(`  owner ${owner}\n  agent ${agent}\n  perTx ${ethers.formatUnits(perTx, 18)} · daily ${ethers.formatUnits(daily, 18)}`);

  if (mock) {
    await (await mock.mint(vault.target, ethers.parseUnits("2500", 18))).wait();
    console.log("  minted 2,500 mock USDT into the vault");
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
