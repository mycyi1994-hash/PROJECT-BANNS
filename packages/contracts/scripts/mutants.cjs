// Do the property tests in fuzz/ notice when a check is missing?
//
// For each line below, this copies the contracts to a temporary folder, removes or weakens that
// one check, runs the property tests there and reports the first property that failed. A line
// that prints MISSED means the tests would not notice that check being gone.
//
//   node scripts/mutants.cjs            every check
//   node scripts/mutants.cjs "margin"   only checks whose name contains the word
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const here = path.resolve(__dirname, "..");
const modules = path.resolve(here, "../../node_modules");
const forge = path.join(modules, "@foundry-rs/forge/bin.mjs");
const V = "contracts/BannsVault.sol";
const A = "contracts/PancakeSpotVenue.sol";

// [what is removed, file, the line as written, what replaces it, which occurrence]
const CHECKS = [
  ["payee allowlist", V, "if (!isMerchant[payee]) revert PayeeNotAllowed();", ""],
  ["per-payment limit", V, "if (amount > perTxLimit) revert OverTxLimit();", ""],
  ["daily limit", V, "if (spentToday + amount > dailyLimit) revert OverDailyLimit();", ""],
  ["freeze on payments", V, "if (paused) revert Paused();", ""],
  ["agent-only payments", V, "bytes32 intentHash) external onlyAgent {", "bytes32 intentHash) external {"],
  ["owner-only withdrawal", V, "function withdraw(address to, uint256 amount) external onlyOwner {", "function withdraw(address to, uint256 amount) external {"],
  ["approval signature", V, "if (!SignatureChecker.isValidSignatureNow(owner, digest, ownerSig)) revert BadSignature();", ""],
  ["approval is single-use", V, "used[b.id] = true;", ""],
  ["approval cap", V, "if (amount > b.maxAmount) revert OverBannLimit();", ""],
  ["approval expiry", V, "if (block.timestamp > b.validUntil) revert BannExpired();", ""],
  ["approval revocation", V, "if (revoked[b.id]) revert BannIsRevoked();", ""],
  ["venue allowlist", V, "if (!isVenue(o.venue)) revert VenueNotAllowed();", ""],
  ["market allowlist", V, "if (!isMarket[o.venue][o.market]) revert MarketNotAllowed();", ""],
  ["pause after a loss", V, "if (block.timestamp < cooldownUntil) revert CooldownActive();", ""],
  ["loss measured by the vault", V, "lossToday += loss;", ""],
  ["leverage cap", V, "if (o.leverage == 0 || (r.maxLeverage != 0 && o.leverage > r.maxLeverage)) revert OverLeverage();", ""],
  ["margin cap", V, "if (r.maxMargin != 0 && o.margin > r.maxMargin) revert OverMargin();", ""],
  ["daily loss limit", V, "if (r.dailyLoss != 0 && lossToday >= r.dailyLoss) revert OverDailyLoss();", ""],
  ["quiet hours", V, "if (_quiet(r)) revert QuietHours();", ""],
  ["looser rules are queued", V, "if (_tighter(r, rules)) {", "if (true) {"],
  ["queued rules wait a day", V, "if (block.timestamp < pendingRulesAt) revert RulesLocked();", ""],
  ["higher limits are queued", V, "if (perTxLimit_ <= perTxLimit && dailyLimit_ <= dailyLimit) {", "if (true) {"],
  ["queued limits wait a day", V, "if (block.timestamp < pendingPolicyAt) revert PolicyLocked();", ""],
  ["attempt keeps the caller", V, "return msg.sender == address(this) ? _acting : msg.sender;", "return msg.sender == address(this) ? owner : msg.sender;"],
  ["refusals are counted", V, "refusals += 1;", ""],
  ["withdrawal waits for the delay", V, "if (block.timestamp < w.readyAt) revert WithdrawLocked();", ""],
  ["withdrawal must be the one requested", V, "if (w.readyAt == 0 || w.to != to || w.amount != amount) revert WithdrawNotRequested();", ""],
  ["approval waits under a delay", V, "if (seen <= lockedSince || block.timestamp < seen + withdrawDelay) revert WithdrawLocked();", ""],
  ["new venue waits under a delay", V, "venueSince[venue] = uint64(block.timestamp) + withdrawDelay;", "venueSince[venue] = uint64(block.timestamp);"],
  ["limit raise waits as long as the delay", V, "return withdrawDelay > RULE_DELAY ? withdrawDelay : RULE_DELAY;", "return RULE_DELAY;"],
  ["shorter delay is queued", V, "if (delay >= withdrawDelay) {", "if (true) {"],
  ["queued delay waits", V, "if (block.timestamp < pendingWithdrawDelayAt) revert DelayLocked();", ""],
  ["owner exits without the slippage cap", V, "caller == owner ? 0 : rules.maxSlippageBps", "rules.maxSlippageBps"],
  ["vault prices a spot buy", V, "if (r.maxSlippageBps != 0) _checkFill(_worth(s, held), pulled, r.maxSlippageBps);", ""],
  ["vault prices a spot sale", V, "if (bps != 0) _checkFill(returned, _worth(s, o.held), bps);", ""],
  ["vault refuses a stale price", V, "if (answer <= 0 || block.timestamp > updatedAt + s.maxAge) revert StalePrice();", "if (answer <= 0) revert StalePrice();"],
  ["vault counts what it bought", V, "uint256 held = IERC20(s.base).balanceOf(address(this)) - baseBefore;", "uint256 held = IERC20(s.base).balanceOf(address(this));"],
  ["bought token goes to the vault", A, "_swap(address(quote), base, margin, limit, msg.sender)", "_swap(address(quote), base, margin, limit, address(this))"],
  ["spot only", A, "if (!long || leverage != 1) revert SpotOnly();", ""],
  ["listed tokens only", A, "if (!isListed[base]) revert UnknownMarket();", ""],
  ["proceeds go to the vault", A, "_swap(p.base, address(quote), p.amount, 0, msg.sender)", "_swap(p.base, address(quote), p.amount, 0, address(this))"],
  ["agent's own minimum", A, "router.swapExactTokensForTokens(amount, minOut,", "router.swapExactTokensForTokens(amount, 0,"],
];

const only = process.argv.slice(2);
const work = fs.mkdtempSync(path.join(os.tmpdir(), "banns-mutants-"));
let caught = 0;
let tried = 0;

for (const [name, file, line, replacement, nth = 1] of CHECKS) {
  if (only.length && !only.some((word) => name.includes(word))) continue;
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work);
  fs.cpSync(path.join(here, "contracts"), path.join(work, "contracts"), { recursive: true });
  fs.cpSync(path.join(here, "fuzz"), path.join(work, "fuzz"), { recursive: true });
  const toml = fs.readFileSync(path.join(here, "foundry.toml"), "utf8").replaceAll("../../node_modules", modules);
  fs.writeFileSync(path.join(work, "foundry.toml"), toml);

  const source = fs.readFileSync(path.join(work, file), "utf8");
  let at = -1;
  for (let i = 0; i < nth; i++) at = source.indexOf(line, at + 1);
  if (at < 0) throw new Error(`"${name}": the line is no longer in ${file}`);
  fs.writeFileSync(path.join(work, file), source.slice(0, at) + replacement + source.slice(at + line.length));

  const out = spawnSync("node", [forge, "test"], { cwd: work, encoding: "utf8" }).stdout;
  if (!/\[PASS\]|\[FAIL/.test(out)) throw new Error(`"${name}": the tests did not run\n${out.slice(-600)}`);
  const said = [...new Set([...out.matchAll(/\[FAIL: ([^;\]]+)/g)].map((m) => m[1].trim()))];
  tried += 1;
  if (said.length) caught += 1;
  console.log(`${said.length ? "caught" : "MISSED"}  ${name.padEnd(40)} ${said[0] ?? ""}`);
}

fs.rmSync(work, { recursive: true, force: true });
console.log(`\n${caught} of ${tried} missing checks were noticed`);
process.exitCode = caught === tried ? 0 : 1;
