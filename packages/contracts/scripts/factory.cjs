/**
 * Add the testnet factory to an existing deployment, so anyone can make their own vault.
 *
 *   PRIVATE_KEY=0x... npx hardhat run scripts/factory.cjs --network bscTestnet
 *
 * Reads deployments/<network>.json (written by prove.cjs), deploys BannsTestnetFactory against
 * the same mock token and venue, and records its address there and in the app's deployment.json.
 */
const fs = require("node:fs");
const path = require("node:path");
const { ethers, network } = require("hardhat");

async function main() {
  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  const factory = await ethers.deployContract("BannsTestnetFactory", [d.token, d.venue]);
  await factory.waitForDeployment();
  d.factory = factory.target;
  d.factoryTx = factory.deploymentTransaction().hash;
  fs.writeFileSync(file, JSON.stringify(d, null, 2) + "\n");
  console.log(`BannsTestnetFactory on ${network.name}: ${factory.target}`);

  const appFile = path.join(__dirname, "..", "..", "..", "apps", "assistant", "src", "deployment.json");
  const app = JSON.parse(fs.readFileSync(appFile, "utf8"));
  if (app.vault === d.vault) {
    Object.assign(app, { factory: d.factory, token: d.token, venue: d.venue, people: d.people });
    fs.writeFileSync(appFile, JSON.stringify(app, null, 2) + "\n");
    console.log(`updated ${path.relative(process.cwd(), appFile)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
