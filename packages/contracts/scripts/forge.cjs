// Runs Foundry's forge and exits with its status. The npm wrapper (@foundry-rs/forge/bin.mjs) does not
// pass the exit code on, so failing fuzz tests used to end `npm test` and CI with success.
const { spawnSync } = require("node:child_process");
const { existsSync, readdirSync } = require("node:fs");
const { dirname, join } = require("node:path");

const root = dirname(dirname(require.resolve("@foundry-rs/forge/package.json")));
const exe = process.platform === "win32" ? "forge.exe" : "forge";
const candidates = [
  ...readdirSync(root)
    .filter((d) => d.startsWith("forge-"))
    .map((d) => join(root, d, "bin", exe)),
  join(root, "forge", "dist", exe),
];
const bin = candidates.find((p) => existsSync(p));
if (!bin) {
  console.error("forge binary not found under " + root);
  process.exit(1);
}
const r = spawnSync(bin, process.argv.slice(2), { stdio: "inherit" });
process.exit(r.status ?? 1);
