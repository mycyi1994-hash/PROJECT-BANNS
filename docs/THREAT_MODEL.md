# Threat model

> This document covers the kernel (`packages/core`) and the vault contract (`packages/contracts`). Its examples (bookings, inbox, friends' agents) come from the earlier kernel demo in `apps/web`. The trader app is `apps/assistant`, and the [README](../README.md) says which of its rules the contract enforces today.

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
| 20 | A stolen or phished owner key empties the vault at once (with a withdrawal delay set) | `withdraw` needs a request that has waited; a signed approval, a new venue and a higher limit wait as well; making itself the agent does not help | Hardhat limits |
| 21 | Refusals disappear because reverted calls leave no log | The agent routes calls through `attempt`; each refusal is a `Refused` event and a count | Hardhat attempt |
| 22 | Hijacked agent buys or sells at a bad price: a thin pool, or one it pushed out of line first | Adapter `SlippageTooHigh` against a Chainlink feed, with the cap taken from the owner's rules; `StalePrice` if the feed is old; the owner can still close | Hardhat PancakeSwap venue |
| 23 | Hijacked agent picks its own route, pool or recipient on the exchange | The adapter builds the route itself from the listed token and sends proceeds only to the vault that opened the position | Hardhat PancakeSwap venue |

## Known limits

- **Prototype.** The vault has not been audited and is deployed on testnet only. Do not use with real funds.
- **A venue is trusted once allowlisted.** The order gate limits what the agent can ask a venue to do; it cannot limit what the venue does with the margin. The PancakeSwap adapter has no owner and no settings, holds each position for the vault that opened it and pays out only to that vault; the router behind it is trusted as it is.
- **Centralized exchanges are outside the vault.** An order placed with an exchange API key never reaches the contract. The mitigation there is trade-only keys with withdrawals off.
- **Without a withdrawal delay the owner can always withdraw.** Trading rules guard orders through the vault. They are a commitment device, not a lock on the owner's money.
- **The withdrawal delay holds against the owner key alone.** It gives time to notice and cancel, not a second key: whoever holds the owner key can still wait the delay out. Venues, markets, payees and limits set before the delay was switched on stay as they were.
- **The slippage cap is enforced by the venue adapter, not the vault.** The vault passes the owner's cap with every order; an allowlisted venue that ignored it would not be caught. The check trusts one Chainlink feed per token and takes the stablecoin to be worth one dollar. When the owner closes a position the cap is off.
- **The exchange test uses mock tokens.** The router and the feed on testnet are PancakeSwap's and Chainlink's; the pool was created by the proof script and priced at the feed at that moment.
- **`attempt` records only what is sent through it.** A thief with the agent key can call the vault directly and revert without an event. That changes what is logged, never what is allowed.
- **On-chain signature is ECDSA.** The vault checks EIP-712 with ECDSA or ERC-1271. The post-quantum signature protects the kernel's approval path; on-chain post-quantum verification depends on a PQ-capable ERC-1271 account, which is on the roadmap.
- **The scanner is a heuristic.** The injection scanner only labels and quarantines. The guarantee comes from the data-flow check and the bann, not from the scanner catching everything.
- **Taint matching is literal.** A value the model transforms (for example, re-encodes an address) may not match its source. Identity arguments must also match a trusted source (contacts, verified merchants, the user's own words) to avoid a bann; unknown payees always need a bann.
- **Device compromise.** If the phone's keys are stolen, the attacker can approve banns. Passkeys in the secure enclave and an owner-only `setPaused` freeze are the mitigations.
- **Demo data.** Inbox, places and friends are simulated in `world.ts`.
