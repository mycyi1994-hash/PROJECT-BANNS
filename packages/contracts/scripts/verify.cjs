/**
 * Publish the source of the deployed contracts on Sourcify, which also passes it on to the
 * block explorer. No key needed.
 *
 *   npx hardhat run scripts/verify.cjs --network bscTestnet
 *
 * Reads deployments/<network>.json and the compiler input Hardhat kept in artifacts/build-info.
 */
const fs = require("node:fs");
const path = require("node:path");
const { network } = require("hardhat");

const SOURCIFY = "https://sourcify.dev/server/v2";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", `${network.name}.json`), "utf8"));
  const dir = path.join(__dirname, "..", "artifacts", "build-info");
  const builds = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
  const targets = [
    ["contracts/BannsVault.sol:BannsVault", d.vault, d.deployTx],
    ["contracts/BannsTestnetFactory.sol:BannsTestnetFactory", d.factory, d.factoryTx],
    ["contracts/PancakeSpotVenue.sol:PancakeSpotVenue", d.dex?.adapter, d.dex?.deployTx],
  ];
  const passkey = path.join(__dirname, "..", "deployments", `passkey-${network.name}.json`);
  if (fs.existsSync(passkey)) {
    const k = JSON.parse(fs.readFileSync(passkey, "utf8"));
    targets.push(["contracts/PasskeyOwner.sol:PasskeyOwner", k.passkeyOwner, k.deployTx]);
  }
  targets.splice(0, targets.length, ...targets.filter(([, address]) => address));

  for (const [id, address, creationTransactionHash] of targets) {
    const [file, name] = id.split(":");
    // Hardhat keeps older builds around: take the one that produced the current artifact.
    const current = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts", file, `${name}.json`), "utf8")).bytecode;
    const build = builds.find((b) => `0x${b.output?.contracts?.[file]?.[name]?.evm.bytecode.object}` === current);
    if (!build) throw new Error(`No build for ${id}. Run "npx hardhat compile" first.`);
    const res = await fetch(`${SOURCIFY}/verify/${d.chainId}/${address}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stdJsonInput: build.input, compilerVersion: build.solcLongVersion, contractIdentifier: id, creationTransactionHash }),
    });
    const job = await res.json();
    if (!job.verificationId) {
      console.log(`${name}: ${JSON.stringify(job).slice(0, 300)}`);
      continue;
    }
    for (let i = 0; i < 30; i++) {
      await sleep(4000);
      const status = await (await fetch(`${SOURCIFY}/verify/${job.verificationId}`)).json();
      if (!status.isJobCompleted) continue;
      console.log(`${name} ${address}: ${status.contract?.match ?? JSON.stringify(status.error ?? status).slice(0, 300)}`);
      break;
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
