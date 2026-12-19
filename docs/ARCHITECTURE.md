# Architecture

> This document covers the kernel (`packages/core`) and the vault contract (`packages/contracts`). Its examples (bookings, inbox, friends' agents) come from the earlier kernel demo in `apps/web`. The trader app is `apps/assistant`, and the [README](../README.md) says which of its rules the contract enforces today.

Banns splits a personal agent into a part that may be wrong (the model) and a part that must not be (the kernel, the user's device and the vault). Everything that can move money or speak for the user goes through the second part.

```
┌──────────── user's phone ────────────┐        ┌──────────── Banns service ────────────┐        ┌──── BNB Chain ────┐
│ UserDevice                           │        │ Planner (Claude or scripted)          │        │ BannsVault        │
│  · Ed25519 + ML-DSA-65 keys          │ bann   │   proposes tool calls                 │  tx    │  · autonomous lane│
│  · EVM key (EOA or ERC-1271 owner)   │◀───────│ BannsAgent kernel                     │───────▶│  · mandate lane   │
│  · approves / objects                │───────▶│   validate → taint check → policy     │        │  · audit anchors  │
│  · memory key (AES-256-GCM)          │approval│   → bann → verify → execute → audit   │        └───────────────────┘
└──────────────────────────────────────┘        │ Tools · TaintTracker · AuditLog       │
                                                │ EncryptedMemory (ciphertext only)     │◀──────▶ friends' agents
                                                └───────────────────────────────────────┘  signed envelopes (free/busy)
```

## Kernel loop (`packages/core/src/agent.ts`)

`BannsAgent.act(name, args)` is the only way a planner can touch the world.

1. **Validate.** Unknown tool or malformed arguments: rejected, and the model is told why.
2. **Read path.** `read` tools run immediately. Their output is observed by the `TaintTracker` with a provenance record (`source`, `origin`, `trusted`) and scanned for injection signals. The model receives untrusted output inside `<untrusted>` fences.
3. **Describe.** The tool turns its arguments into a human title, summary and a machine **scope** (`pay`, `communicate`, `share`, `commit`).
4. **Data-flow check.** `TaintTracker.check(args)` looks for each argument value in what the agent has seen. Identity arguments (payee, recipient, address, ...) that appear only in untrusted content produce a `block` finding. Amounts that appear in untrusted content produce a `warn` finding. Numbers are matched as whole tokens, so `120` does not match `1200`.
5. **Policy.** `decide()` maps action kind, findings, counterparty, payee verification, whether the autonomous lane fits, and the autonomy level to `allow`, `bann` or `deny`:

   | Kind | guarded | balanced | autopilot |
   |---|---|---|---|
   | read, remember, reduce | allow | allow | allow |
   | share with a known friend | bann | allow | allow |
   | communicate with a known contact, no warnings | bann | allow | allow |
   | commit (bookings, contracts) | bann | bann | allow if known and no warnings |
   | pay inside the autonomous lane, no warnings | bann | allow | allow |
   | pay outside the lane | bann | bann | bann |
   | any `block` finding | deny | deny | deny |

   Payments of 100 USDT or more, unverified payees and any warning raise the risk to high.
6. **Bann.** The kernel builds a `Bann` (canonical JSON), emits it to the UI, and waits for the device's `Approval`.
7. **Verify.** `verifyApproval()` checks that the approval's intent hash equals `sha256(canonicalJson(bann))` and that the hybrid signature verifies under the user's identity and the verify policy (default: both `ed25519` and `ml-dsa-65`). Any mismatch is a hard stop.
8. **Execute.** Payments go to the vault with the EIP-712 signature; other tools run with the approved arguments only.
9. **Audit.** Every step is appended to `AuditLog`, a hash chain. `anchorAudit()` posts its Merkle root to the vault.

## Bann format (`packages/core/src/bann.ts`)

```ts
interface Bann {
  v: 1; id: Hex; createdAt: number; expiresAt: number;
  principal: string; agent: string;          // did:banns identities
  tool: string; kind: ActionKind;
  title: string; summary: string;            // what the user reads
  params: unknown;                            // exact tool arguments
  scope: Scope;                               // what the vault / tool enforces
  provenance: { requestedBy; sources; taint }; // why the agent wants this
  risk: { level; reasons };
}
```

For payments the device also signs the EIP-712 struct the vault checks:

```
Bann(bytes32 id, address payee, uint256 maxAmount, uint64 validAfter, uint64 validUntil, bytes32 intentHash)
domain: { name: "BannsVault", version: "1", chainId, verifyingContract }
```

`intentHash` ties the on-chain mandate to the full off-chain bann, so the vault and the kernel agree on one object.

## Vault (`packages/contracts/contracts/BannsVault.sol`)

- **Autonomous lane** `spendAutonomous(payee, amount, intentHash)`: agent only; payee must be allowlisted; `amount ≤ perTxLimit`; daily total `≤ dailyLimit`, reset at each UTC day boundary.
- **Mandate lane** `spendWithBann(bann, ownerSig, amount)`: agent only; `validAfter ≤ now ≤ validUntil`; not revoked; not used; `amount ≤ maxAmount`; signature from the owner via OpenZeppelin `SignatureChecker` (EOA or ERC-1271).
- **Order gate** `openOrder({id, venue, market, long, margin, leverage, limit})`: agent only; the venue and the market at that venue must be allowlisted; the request is typed end to end, with no free-form bytes and no recipient, and the venue receives only those fields; refused during the pause after a loss, in quiet hours, above the leverage cap, when the margin of all open orders together would pass the margin cap, when `MAX_OPEN_ORDERS` (5) are already open, or once the day's realised loss has reached its limit. The vault approves exactly `margin` to the venue for the call. `closeOrder(id)` (agent, owner, or the venue for a liquidation) calls the venue and measures the loss from the vault's own balance change, then starts the pause and adds to the day's loss. `closeOrderAtLeast(id, minReturned)` does the same but reverts if less than `minReturned` comes back, so an owner closing in a hurry is not sandwiched. `writeOff(id)` (owner only) gives up on an order the venue cannot close: the whole margin counts as lost.
- **Trading rules** `setRules(rules)`: owner only. Rules at least as strict as the current ones apply at once; anything looser is queued and `applyRules()` works only after `RULE_DELAY` (24 hours) or the withdrawal delay, whichever is longer. `cancelRules()` drops a queued change.
- **Slippage cap** `rules.maxSlippageBps` (0 = off), checked by the vault itself for spot markets. `setSpotMarket(venue, market, base, feed, maxAge)` (owner only, once per market) names the token the market trades and a Chainlink feed for it. On `openOrder` the vault measures how much of the token landed in its own balance and refuses the fill if it is worth less than the margin by more than the cap (`FillOffPrice`), or if the feed is older than `maxAge` (`StalePrice`); on `closeOrder` it approves the venue for exactly the tokens it holds for that order and compares what came back with their price. When the owner closes, the cap is off, so a rule can never trap the owner in a position. While the cap is off the agent can neither buy nor sell a spot market (`SlippageRuleOff`): nothing would stop a sandwiched fill. A spot token left over from a written-off order can be taken out with `requestRescue`/`rescue`, which wait like a withdrawal and never touch tokens backing an open order.
- **PancakeSwap adapter** (`PancakeSpotVenue.sol`): an `IBannsVenue` over a PancakeSwap v2 router. It trades only for a vault that has the market set as spot (`NotSpotMarket`), only tokens listed at deployment (`UnknownMarket`), long and 1x only (`SpotOnly`). `open` swaps the vault's stablecoin for the token along a route the adapter builds itself and sends the token to the vault; `close` takes the token back from the vault and sells it straight back to the vault. It checks no prices itself: the vault does. No owner, nothing to configure after deployment.
- **Passkey owner** (`PasskeyOwner.sol`): a contract that can be the vault's owner. It holds a P-256 public key; `execute(target, data, deadline, auth)` runs one call after checking a WebAuthn assertion (user verification required) over `keccak256(chainid, this, target, value, keccak256(data), nonce, deadline)` and refuses it after `deadline` (`Expired`), and `isValidSignature` approves a bann whose EIP-712 digest the passkey signed. `setPasskey` replaces the key, only through `execute`, so only the current passkey can rotate it. There is no recovery: a lost passkey is a lost owner. Uses the secp256r1 precompile where the chain has one (BNB Chain does), OpenZeppelin's Solidity verifier otherwise.
- **Spending limits** `setPolicy(perTx, daily)`: owner only. Lowering applies at once; raising either limit is queued and `applyPolicy()` works only after the wait. `cancelPolicy()` drops a queued raise.
- **Withdrawal delay** `setWithdrawDelay(seconds)` (at most 30 days): owner only, off by default. While it is set, `withdraw` needs a matching `requestWithdraw` that has waited the delay; `spendWithBann` needs the bann to have been shown to the vault with `announceBann` and to have waited the delay; a venue or market allowlisted from then on, and a market given a price feed, become usable only after the delay; a new agent key takes over only after the delay (`applyAgent`), while switching the agent off is instant; and raising limits, loosening a trading rule or shortening the delay waits for the delay or 24 hours, whichever is longer. Lengthening the delay is instant and drops anything requested or announced before. The property tested: with a delay set, the owner key alone cannot move more than the daily pocket money out sooner than the delay, even by making itself the agent.
- **Refusals as events** `attempt(calldata)`: agent only. The vault calls itself with the given calldata and treats the agent as the caller, so every check runs as it would on a direct call. If the call reverts, nothing changes, `refusals` goes up by one and `Refused(caller, selector, reason, callHash)` is emitted, where `reason` is the selector of the custom error.
- Other owner controls: `setMerchant`, `setVenue`, `setMarket`, `setPaused` (freezes spending and new orders; closing stays possible), `revokeBann`, `setAgent`, `setOwner`. `setOwner` drops every change the old owner queued (policy, rules, agent, withdrawal delay, withdrawal, rescue), so a stolen key handed off cannot leave a timed change behind.
- **Mixed changes.** A `setPolicy` or `setRules` that tightens some fields and loosens others applies the tighter half at once and queues only the rest for a day.
- `anchorAudit(root, seq)` records the audit chain's Merkle root.

`packages/core/src/vault.ts` is a TypeScript model of the vault: the two spending lanes, the wait on raising limits, the order gate and trading rules, the withdrawal delay and `attempt`. `packages/contracts/test/vectors.test.cjs` writes the contract's behaviour on 90 steps to `packages/core/test/vectors/vault-vectors.json`, and `vault-differential.test.ts` replays them against the model, refusal count included. Spot pricing is not modelled: the model takes the venue's fill as given.

## Property tests (`packages/contracts/fuzz`)

Foundry's `forge`, installed from npm (`@foundry-rs/forge`), with the handful of cheatcodes it needs declared in `Vm.sol`, so there is no library checkout. Hardhat still builds and runs everything else. `npm run fuzz -w @banns/contracts` runs them; `npm test` includes them.

- `HijackedAgent.t.sol`: an owner who behaves, the agent key in the wrong hands and an outsider around one vault. The handler keeps its own ledger of what the owner's settings allowed at each moment and compares every call that went through against it.
- `StolenOwnerKey.t.sol`: the owner key itself is stolen while a withdrawal delay is set. One invariant: until the delay has passed, no more than the daily pocket money per day leaves the vault.
- `PancakeVenue.t.sol`: the adapter on a constant-product pool whose price is pushed around, with a moving and sometimes stale feed.
- `VaultFuzz.t.sol`: one-shot properties, including that `attempt` decides exactly like a direct call (the same call is run both ways from one snapshot and the resulting states compared).
- `scripts/mutants.cjs`: removes one check at a time from a temporary copy of the contracts and reports whether the property tests notice.

The seed is fixed in `foundry.toml`, so CI runs the same sequences every time.

## Your own vault from the app (`BannsTestnetFactory.sol`, `apps/assistant/src/onchain.ts`)

Testnet only. `BannsTestnetFactory.create(agent, perTxLimit, dailyLimit)` deploys a `BannsVault` with the factory as temporary owner, allowlists the mock venue, hands ownership to the caller, mints 1,000 mock USDT into the vault and forwards the attached tBNB to the agent address for gas. It holds no funds and has no owner. It is not part of the product on mainnet, where a vault is funded by its owner.

In the attack lab the app (viem, loaded only when the wallet button is pressed):

1. asks the injected wallet for an account and for BNB testnet (chain 97);
2. makes a fresh agent key in the browser and calls the factory from the wallet, so the wallet is the vault's owner;
3. sends each attack with the agent key straight to an RPC, with a fixed gas limit so the refusal is mined. Calls a fooled assistant would make (poisoned email, swapped payee, replay, revenge trade) are wrapped in `attempt`, so the transaction succeeds and the reason is read from its `Refused` event; calls made with a stolen key go to the vault directly and the custom error is read by replaying the call one block earlier;
4. asks the wallet for one EIP-712 `Bann` signature, pays it once, and lets the attacker try to swap the payee and replay it;
5. for the trade after a loss, has the agent key open a 300 order on the mock venue, mark it worth 246 and close it, then try a second order. If the visitor has a pause rule in the app and the vault has none, the wallet sends `setRules` first. If the vault is already inside a pause, the losing trade is skipped. An order that no rule stopped is closed again.

Outside the lab:

- **Rules** (`vaultsync.ts`, `signRules` in `onchain.ts`). The Rules page works out what the vault should hold from the app's rules: the pause after a loss, late-night hours (converted to UTC minutes), the leverage cap and the daily loss limit as `Rules`; the daily limit as the policy; the freeze as `paused`. It reads the vault and shows one chip: on chain, waiting (a looser change the vault queued for a day), or sign. A change made on the page asks the wallet straight away for `setRules`, `setPolicy` or `setPaused`; a queued change the app no longer wants is cancelled; one whose day is over is applied with the agent key. Withdrawal lock, new-address confirmation and the allowlist are not settings: the contract always enforces them.
- **Activity** (`vaultEvents`). The Chain filter reads the vault's logs from its creation block (stored when the vault is made) and lists refusals, payments, orders, rule and limit changes and freezes, each linked to the explorer.
- **Prices** (`prices.ts`). BTC, ETH, BNB and SOL come from Binance's public market data. The sample portfolio and trade history keep their dollar amounts: their price levels are moved to the live price and their sizes the other way.

The agent key and the vault address are kept in the browser's storage. That is acceptable only because the vault holds mock tokens; the attacks in the lab are exactly the case where that key is stolen.

## Agent-to-agent (`packages/core/src/a2a.ts`)

Agents exchange `Envelope`s signed with the same hybrid scheme. A friend's agent answers a free/busy request by applying its owner's `DisclosurePolicy` (default: free/busy, first name, dietary preferences; never event titles, locations, health, finances, contacts or credentials). Split requests are paid automatically under the friend's own limit, or become a bann on the friend's phone.

## Memory (`packages/core/src/memory.ts`)

`EncryptedMemory` encrypts each item with AES-256-GCM under a key created on the device. The service stores ciphertext; the demo's privacy tab shows both columns.

## Planners

- `ScriptedPlanner` (`planners/scripted.ts`): deterministic scenarios in Korean and English, used for the demo and tests. It calls the same `agent.act()` as Claude.
- `ClaudePlanner` (`planners/claude.ts`): Messages API manual tool loop on `claude-opus-5-5`, effort `medium`, cached system prompt, `fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta, and a `refusal` stop-reason check. Tool results that contain untrusted content are fenced; `BLOCKED` results tell the model not to retry.

## Web demo (`apps/web`)

React 19 + Vite. `useBanns` creates a session in the browser (keys, vault model, friends) and wires the device's approve callback to the bann card buttons. `server/api.mjs` proxies `/api/anthropic/v1/messages` with the server's key, an allowlisted model, a `max_tokens` cap and a per-IP rate limit; `/api/health` tells the UI whether Claude is available.
