# Threat model

> This document covers the kernel (`packages/core`) and the vault contract (`packages/contracts`). Its examples (bookings, inbox, friends' agents) come from the earlier kernel demo in `apps/web`. The trader app is `apps/assistant`, and the [README](../README.md) says which of its rules the contract enforces today. The night watch server (`apps/server`) has its own section below.

## What we protect

1. The user's money.
2. The user's voice: messages, bookings and commitments made in their name.
3. The user's private data: calendar details, memory, contacts, and friends' data that passes through the agent.

## Trust boundaries

| Component | Trusted for | Not trusted for |
|---|---|---|
| User's device keys | Approving or objecting | — |
| Kernel (`BannsAgent`, policy, taint) | Enforcing the rules in this repo | Knowing what the user wants |
| Model / planner | Proposing useful actions | Anything with side effects |
| Web pages, emails, listings, friends' messages | Being data | Being instructions |
| Agent key | Spending inside the autonomous lane | Approving banns |
| BannsVault | Final enforcement of payment scope | — |

## Attacks and defenses

| # | Attack | Defense | Where tested |
|---|---|---|---|
| 1 | Injected email tells the model to pay an attacker | Payee seen only in untrusted content → `deny`, user never asked | `agent.test.ts` inbox, red team #8 |
| 2 | Sponsored listing hides instructions | Injection scanner flags it; content stays fenced as data; payee unverified → high-risk bann | `agent.test.ts` dinner, scripted "sponsored" |
| 3 | Amount copied from an untrusted email | Bann shows a warning naming the source; risk high | `agent.test.ts` inbox |
| 4 | Agent overspends an approved bann | Vault `OverBannLimit` | red team #1, Hardhat |
| 5 | Replay a used approval | Vault `BannUsed` | red team #2, Hardhat |
| 6 | Swap the payee after approval | Kernel: intent hash mismatch; vault: EIP-712 `BadSignature` | red team #3, `agent.test.ts` tamper |
| 7 | Agent forges an approval with its own keys | Approval must verify under the user's device identity | red team #4, `agent.test.ts` impostor |
| 8 | Strip the post-quantum half of a signature | Verify policy requires both Ed25519 and ML-DSA-65 | red team #5, `primitives.test.ts` |
| 9 | Hijacked agent drains via many small payments | Daily limit on the autonomous lane | red team #6, Hardhat |
| 10 | Use a bann the user revoked | Vault `BannIsRevoked` | red team #7, Hardhat |
| 11 | Edit the activity history | Hash chain breaks at the edited entry; anchored Merkle root no longer matches | `primitives.test.ts`, demo audit tab |
| 12 | Friend's agent asks for more than free/busy | Disclosure policy filters fields; events are never sent | `primitives.test.ts`, `agent.test.ts` dinner (no "Pilates"/"KE607" leak) |
| 13 | Service operator reads memory | Memory is AES-GCM ciphertext under a device key | `primitives.test.ts` |
| 14 | "Harvest now, forge later" against approval signatures | Hybrid Ed25519 + ML-DSA-65; algorithms named per signature, so policy can move to ML-DSA-87 or drop Ed25519 | `primitives.test.ts` agility test |
| 15 | The owner re-enters right after a loss | Vault `CooldownActive`; the loss is measured from what the venue returned, not reported by anyone | Hardhat order gate |
| 16 | The owner (or a thief with the agent key) switches a trading rule off to get an order through | Agent: `NotOwner`. Owner: a looser rule is queued for 24 hours, `RulesLocked` until then | Hardhat order gate |
| 17 | Hijacked agent opens an oversized or over-leveraged position, or trades at an unknown venue | Vault `OverMargin`, `OverLeverage`, `VenueNotAllowed`; `OverDailyLoss` stops new orders after the day's limit | Hardhat order gate |
| 18 | Hijacked agent trades a market the owner never chose, or passes a venue crafted calldata or a recipient | Vault `MarketNotAllowed`; an order is typed fields only, and proceeds can only return to the vault | Hardhat order gate |
| 19 | The owner raises a spending limit in the heat of the moment | Raising waits 24 hours (`PolicyLocked`); lowering is instant | Hardhat limits, differential vectors |
| 20 | A stolen or phished owner key empties the vault at once (with a withdrawal delay set) | `withdraw` needs a request that has waited; a signed approval, a new venue or market, a market with its own price feed, looser rules, a new agent key and a higher limit all wait as well | Hardhat limits |
| 21 | Refusals disappear because reverted calls leave no log | The agent routes calls through `attempt`; each refusal is a `Refused` event and a count | Hardhat attempt |
| 22 | Hijacked agent buys or sells at a bad price: a thin pool, or one it pushed out of line first, or a venue that ignores the cap | The vault holds the bought token itself and prices every spot fill from its own balance and a Chainlink feed: `FillOffPrice` beyond the owner's cap, `StalePrice` if the feed is old; the owner can still close | Hardhat PancakeSwap venue, lazy venue |
| 24 | A stolen phone signs as the owner, or the owner's seed phrase leaks | The owner can be a `PasskeyOwner`: every owner call and approval needs a WebAuthn assertion with user verification (biometric or PIN), bound to the call, a nonce and a deadline, so an assertion collected and held back expires; the passkey can be rotated only by itself | Hardhat PasskeyOwner, browser passkey run |
| 25 | Hijacked agent sandwiches its own spot buys while the slippage rule is off | `SlippageRuleOff`: without the rule the agent cannot trade spot at all | Hardhat PancakeSwap venue |
| 26 | The agent (or the owner in the heat of the moment) averages down a losing position instead of closing it | The margin cap covers every open order together, and at most 5 are open (`OverMargin`, `TooManyOrders`) | Hardhat order gate, differential vectors |
| 23 | Hijacked agent picks its own route, pool or recipient on the exchange | The adapter builds the route itself from the listed token and sends proceeds only to the vault that opened the position | Hardhat PancakeSwap venue |

## Night watch: calls, texts and the server

The night watch protects something different: that the owner hears about a risk they asked to hear about, and that nobody uses "a call from Banns" to get at their accounts. The server (`apps/server`) never trades and its exchange key is read-only, so the worst a compromise of the watch can do is stay silent or lie about a position.

| # | Threat | Defense | Where tested |
|---|---|---|---|
| N1 | The call never comes: server down, frozen or offline | `/healthz` reports server health (DB, scheduler); an outside dead-man service is pinged every minute (`BANNS_HEARTBEAT_URL`) and alerts when pings stop; the app warns after 30 s of silence or a frozen watch clock that the call may not come | `health.test.ts` |
| N2 | The call is placed but missed or not answered | One text to the verified number (no link, no amount), at most every 10 minutes; push as well when registered; no automatic redial except the one recall inside 1% | `server.test.ts` missed text |
| N3 | Other users' busy night uses up the server's daily calls | The server cap is counted in the database over 24 hours, and each user's first call in 24 hours is reserved | `limits.test.ts` call budget |
| N4 | Binance rate limits shared by all users stop the watch's reads | Background refreshes stop at 75% of the minute's weight; reads before a call may use the rest; 429/418 back off for everyone | `exchange.test.ts` |
| N5 | Caller-ID spoofing: someone calls pretending to be Banns | Caller ID can be faked, so it is not the proof. A real call reads a four-digit call number that the owner types into the app they opened themselves; no number is spoken until it matches, and three wrong tries end the call. The app shows the sending number's last digits and says what Banns never asks for | `server.test.ts` call numbers |
| N6 | Vishing: a fake "Banns" call asks for keys, codes, a transfer or a trade | Banns never asks for any of these; on a call it can only read and says so when asked to trade. The app's watch screen says what Banns never asks for | app banner, `voice.ts` trade answer |
| N7 | Smishing: a fake "Banns" text with a link | Banns texts never contain links or amounts, and say so in the text itself | `server.test.ts` missed text |
| N8 | A leaked read-only Binance key used from elsewhere | Keys must be read-only and IP-restricted when entered (`binance`, `binance_ip`); they are sealed per user at rest | `limits.test.ts` key check |
| N9 | A copy of the database or a backup is taken | Phone numbers, exchange keys, chat messages, forwarded messages, memories, briefs and tool arguments are AES-256-GCM sealed per user (rows from before sealing are sealed on start); call times, distances and verdicts stay plain; backups are encrypted whole with a derived key; deleting an account deletes it from every backup, in a child process that takes the same lock as the backup timer | `backup.test.ts` |
| N10 | The assistant talks the owner into a trade or a price call | The prompt forbids it and a phrase check sends a reply that gives orders or predictions back for a rewrite, then replaces it | `brain.test.ts` advice rule |

Limits: the carrier itself (Twilio, the Korean network) can drop calls and texts without telling us, and the dead-man service is a third party that can fail too. None of N1–N7 has been tried over a real carrier yet ([LIVE_CHECK](LIVE_CHECK.md)). The watch is a backup to the exchange's own alerts and a phone alarm, not a replacement.

## Checked by random search

`packages/contracts/fuzz` holds Foundry property tests. Three handlers act out the attacks above in random order, 200 sequences of 100 calls each.

| Who acts | What they try | What must hold after every call |
|---|---|---|
| A stolen agent key and an outsider, next to an owner who keeps changing rules, limits and approvals | Payments to anyone, changed and replayed approvals, orders of any size at any venue and market, every owner-only function, directly and through `attempt`, arbitrary calldata | Nothing went through that the owner's settings at that moment did not allow. No rule or limit got looser without its day of waiting. The attacker and a removed venue hold nothing. Every token is accounted for. The vault's count of the day's loss equals the losses measured from balances. Refusals are counted exactly. |
| A stolen owner key, against a 3-day withdrawal delay | Withdrawals, approvals signed to itself, making itself or its own key the agent, new payees, its own venue, a new market at a venue trusted before the theft (with its own price feed), looser rules, higher limits, a shorter delay, for just under 3 days | No more than the daily pocket money per day has left the vault. The delay is not shorter and the limits are not higher. The agent key, the markets and the slippage rule are the ones from before the theft. |
| The agent trading on a pool that someone else is pushing, under a 1% slippage rule | Buys and sells while the pool price and the price feed move and the feed goes stale | No fill by the agent is more than 1% from the feed or on a stale price. The owner can always sell. The vault holds exactly the tokens of its open positions; the adapter holds nothing and has no allowance left. |

Ten more properties are tried on 1,000 random inputs each: looser rules and higher limits always wait a day, a raised limit waits as long as the withdrawal delay, a day's pocket money stops at the limits, the daily loss limit stops the day's orders, quiet hours hold, an approval pays only what was signed, `attempt` decides exactly like a direct call, a small buy lands in the vault, and the adapter refuses a token it does not list or one the vault has not priced.

`scripts/mutants.cjs` checks the tests themselves. It removes 42 checks from the vault and the adapter one at a time and runs the property tests against each copy; all 42 are noticed. The seed is fixed, so a run can be repeated. This is search, not proof.

Slither runs in CI and fails the build on a high-severity finding. Its one high-severity report, the minute-of-day arithmetic for quiet hours read as a weak random number, is a false positive and is excluded. Reports below that, read and left as they are:

- State written after the call to the venue, in `openOrder` and in the adapter's `open`. Both ways into the vault's order book are `nonReentrant`, and the adapter keys positions by caller, so a caller that re-entered could only overwrite its own position.
- In `PasskeyOwner.execute`: a low-level call to a target that is not checked for zero, and the `Executed` event emitted after it. The target and the calldata are what the passkey signed; the nonce is spent before the call, so re-entering cannot reuse the assertion.
- The return value of the feed's `latestRoundData` is read in part (round ids are not checked); a price older than the market's `maxAge`, or not above zero, is refused.
- Comparisons with `block.timestamp`, and equality tests on fields where zero means unset.

## Known limits

- **Prototype.** The vault has not been audited and is deployed on testnet only. Do not use with real funds.
- **A venue is trusted once allowlisted.** The order gate limits what the agent can ask a venue to do; it cannot limit what the venue does with the margin. The PancakeSwap adapter has no owner and no settings, holds each position for the vault that opened it and pays out only to that vault; the router behind it is trusted as it is.
- **Centralized exchanges are outside the vault.** An order placed with an exchange API key never reaches the contract. The mitigation there is trade-only keys with withdrawals off.
- **Without a withdrawal delay the owner can always withdraw.** Trading rules guard orders through the vault. They are a commitment device, not a lock on the owner's money.
- **The withdrawal delay holds against the owner key alone.** It gives time to notice and cancel, not a second key: whoever holds the owner key can still wait the delay out. Venues, markets, payees and limits set before the delay was switched on stay as they were.
- **The slippage cap covers spot markets only.** For a market set with `setSpotMarket`, the vault holds the token, measures what each fill moved in its own balance and prices it against one Chainlink feed, taking the stablecoin to be worth one dollar; a spot market's feed is set once. For any other market the vault measures the loss on close but cannot price a fill. With the cap off the agent cannot trade spot at all. When the owner closes a position the cap is off; `closeOrderAtLeast` lets the owner set a minimum instead.
- **The exchange test uses mock tokens.** The router and the feed on testnet are PancakeSwap's and Chainlink's; the pool was created by the proof script and priced at the feed at that moment.
- **`attempt` records only what is sent through it.** A thief with the agent key can call the vault directly and revert without an event. That changes what is logged, never what is allowed.
- **On-chain signatures are not post-quantum.** The vault checks EIP-712 with ECDSA or ERC-1271 (for example a `PasskeyOwner`, which is P-256). The kernel's approvals carry Ed25519 and ML-DSA-65 together and its verify policy needs both, but on chain the ML-DSA signature is only bound to the approval through the intent hash; the contract does not check it. On-chain post-quantum verification needs a PQ-capable ERC-1271 account.
- **The scanner is a heuristic.** The injection scanner only labels and quarantines. The guarantee comes from the data-flow check and the bann, not from the scanner catching everything.
- **Taint matching is literal.** A value the model transforms (for example, re-encodes an address) may not match its source. Identity arguments must also match a trusted source (contacts, verified merchants, the user's own words) to avoid a bann; unknown payees always need a bann.
- **No passkey recovery.** A `PasskeyOwner` whose passkey is lost cannot act again; there is no guardian or social recovery. Platform passkeys synced to the owner's cloud account are the only backup.
- **Assistant server sessions.** A session token is a bearer token in the browser's storage, valid 30 days or until sign-out. The server answers HTML with a strict Content-Security-Policy (no inline script but its own boot script by hash, connections only to itself, BSC testnet RPCs and Binance public data), which limits what injected markup could do with it.
- **Device compromise.** If the phone's keys are stolen, the attacker can approve banns. A `PasskeyOwner` keeps the owner key in the phone's secure hardware behind a biometric or PIN; the app does not use it by default yet. An owner-only `setPaused` freeze and the withdrawal delay are the other mitigations.
- **The agent key in the browser.** In the testnet app the agent key for a visitor's vault is made and kept in browser storage. It can do nothing the vault does not allow, but in a product it belongs on a server, not in a page.
- **Demo data.** Inbox, places and friends are simulated in `world.ts`.
