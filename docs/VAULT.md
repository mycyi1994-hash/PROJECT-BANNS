# Banns Vault (on-chain rules, BNB testnet)

> This is the earlier part of Banns. The night watch and the voice teammate in the [README](../README.md) do not depend on it: the night watch has no order path and never moves funds. The vault is where the assistant's money tools run, on testnet only.

**Your trading rules, kept by the chain. Even when the AI is fooled.**

[Live app](https://mycyi1994-hash.github.io/PROJECT-BANNS/) · [한국어](VAULT.ko.md) · [Architecture](ARCHITECTURE.md) · [Threat model](THREAT_MODEL.md) · [S6 application notes](APPLICATION.md)

Traders now hand AI assistants their exchange keys and wallets. Two things go wrong:

1. **The AI gets fooled.** One poisoned email or post is enough to make a model send funds to an attacker. "The model will ask first" is a line in a prompt, not a security boundary.
2. **You break your own rules.** Two minutes after a loss, you re-enter at 20x. The rule lived in your head, so nothing stopped you.

Banns is a personal AI assistant for traders that takes the rules out of the prompt and out of your head. You say a rule in plain words, sign it once on your phone, and it goes into an on-chain vault. After that the vault refuses anything outside the rule, whoever asks: the AI, an attacker holding the AI's key, or you right after a loss.

> *Banns* are the public notice read out before a wedding, so anyone could object before it became binding. Same idea, for money an AI is about to move.

## What you can do in the app

Open the [live app](https://mycyi1994-hash.github.io/PROJECT-BANNS/) on a phone, or in a narrow browser window. It runs in Korean and English.

- **Make a rule by saying it.** "Block orders for 30 minutes after a loss." "Leverage up to 5x." "Daily loss 100 USDC." You sign once; removing a rule waits 24 hours.
- **Ask it to move money.** "Send 50 USDC to Jimin" becomes an approval card. Nothing happens until you hold the button.
- **Watch an attack fail.** The attack lab runs five attacks against your vault: a poisoned airdrop email, a stolen agent key, a payee swapped after approval, a replayed approval, and you right after a loss. Each shows which check refused it.
- **See your trading.** Positions, a trade journal with a weekly report, a what-if slider for liquidation, a security checkup and a daily briefing.

## What is real and what is not

This is a prototype with no users yet, on testnet only. The table is the honest status.

| Piece | Status |
|---|---|
| `packages/contracts` · `BannsVault.sol` | Real Solidity, 52 Hardhat tests pass (60 with the 7 `PasskeyOwner` tests and the differential test below). **Deployed on BNB Smart Chain testnet** at [`0x6076a5B0…d592`](https://testnet.bscscan.com/address/0x6076a5B0Ed7C4415d2DF16C57a36eC010Eb5d592), with every attack sent to it as a real transaction (see [On-chain proof](#on-chain-proof)). Not audited, not on mainnet. |
| `PasskeyOwner.sol` | A passkey (Face ID, fingerprint) as the vault's owner instead of a seed phrase. 7 Hardhat tests (including assertion expiry and passkey rotation), plus a run with a real browser passkey that froze, unfroze and approved a payment on a testnet vault (see [Passkey owner](#passkey-owner)). The app does not use it yet. |
| `packages/core` · agent kernel | Real TypeScript, 38 tests pass. Policy engine, injection data-flow check, signed approvals, hash-chained audit log, vault model. The app does not run the kernel yet (see below). |
| Differential test | The Hardhat test writes 90 vault steps to JSON: spending, approvals, the order gate and trading rules, the withdrawal delay, and refusals through `attempt`. The TypeScript vault model replays them and must match the contract on every step, refusal count included. Passing. |
| Property tests | Foundry fuzzing in `packages/contracts/fuzz`. Ten invariants are checked over random sequences of calls (200 sequences of 100 calls each), nine one-shot properties over 1,000 random inputs each, and one fixed PancakeSwap round trip: 20 in all. A stolen agent key, an outsider and a stolen owner key each try everything they can, in any order. `scripts/mutants.cjs` then removes 42 checks from the contracts one at a time, and the tests notice every one. Passing. |
| `apps/assistant` · the trader app | Real UI. **Live:** market prices from Binance's public data; and, with a browser wallet on BNB testnet, **your own vault**: the rules you set in the app are written into it, the attack lab sends all five attacks to it as real transactions, and the activity log reads its events. **Sample data:** your balances, positions, trade history and briefing (no exchange is connected), and the assistant's answers (scripted, no language model in the app yet). |

What the contract enforces today:

- **Who can receive.** Autonomous spending only goes to addresses you allowlisted (`PayeeNotAllowed`).
- **How much.** Per-transaction and daily limits (`OverTxLimit`, `OverDailyLimit`).
- **Exactly what you signed.** Larger transfers need an EIP-712 approval bound to one payee, capped, time-boxed, single-use and revocable (`BadSignature`, `BannUsed`, `BannExpired`, `BannIsRevoked`).
- **Only you change the rules.** The agent key cannot raise limits, add payees, change trading rules or withdraw (`NotOwner`). One call from your device freezes everything (`Paused`).
- **Trading rules.** Orders go only to venues and markets you allowlisted (`VenueNotAllowed`, `MarketNotAllowed`), and only inside your rules: a pause after a losing trade (`CooldownActive`), a leverage cap (`OverLeverage`), a cap on the margin of all open orders together (`OverMargin`) and on how many are open (`TooManyOrders`), quiet hours (`QuietHours`) and a daily loss limit (`OverDailyLoss`) and a cap on how far a spot fill may be from an oracle price (`FillOffPrice`, `StalePrice`); with that cap off the agent cannot trade spot at all (`SlippageRuleOff`). The vault measures each loss itself, from what the venue sends back, and prices each spot fill itself, from what lands in its own balance and a Chainlink feed, so neither a losing trade nor a bad fill can be reported away by the venue. An order is a fixed set of typed fields: the agent cannot hand a venue free-form data or name a recipient.
- **Rules bind you too.** Making a rule stricter is instant. Making it looser waits 24 hours (`RulesLocked`), so switching a rule off two minutes after a loss does nothing. Raising a spending limit waits the same way (`PolicyLocked`); lowering one is instant.
- **A lock on withdrawals, if you want one.** Set a withdrawal delay and money leaving on your word waits that long: a withdrawal has to be requested first (`WithdrawNotRequested`, `WithdrawLocked`), a signed approval has to be shown to the vault first, a newly allowlisted venue or market cannot be used yet, a new agent key does not take over yet, and raising the limits, loosening a trading rule or shortening the delay waits at least as long. Daily pocket money and switching the agent key off stay instant.
- **Refusals on the record.** A reverted transaction leaves no log. The agent can send its calls through `attempt`, which checks them exactly the same way and records each refusal as a `Refused` event naming the rule that stopped it, with a running count (`refusals`).

What is not done yet:

- **No language model in the app.** The assistant's replies are scripted. The kernel has a Claude planner (Messages API tool loop), but it needs an API key on a server, and the app is a static page with no server, so the two are not joined yet.
- **One real venue, spot only, testnet only.** `PancakeSpotVenue` puts the PancakeSwap v2 router on BNB testnet behind the order gate. The two tokens in the pool are mocks deployed by the proof script and the stablecoin is taken to be worth one dollar. There is no perpetuals venue: leverage and margin rules are exercised against a mock venue, and the lab in the app trades on that mock. For a perpetuals venue the vault can measure the loss when a position closes, but not price the fill the way it does for spot.
- **Your rules reach the chain only with a wallet on testnet.** Without one, rules stay in the app. A rule removed in the app waits a day in the app and is queued for a day by the vault; the two clocks start together but are separate.
- **The wallet flow is tested with a scripted wallet only.** It ran end to end on BNB testnet with a stand-in for the browser wallet; it has not been tried across wallet apps or on phones. The AI key for your vault is made in the browser and kept in its storage, which is fine for testnet and not for real funds.
- **No audit and no formal proof.** The property tests search at random; they prove nothing. Slither runs in CI and fails the build on a high-severity finding; what it reports below that is listed in the [threat model](THREAT_MODEL.md).
- **Post-quantum signatures stop at the kernel.** Approvals in the kernel are signed with Ed25519 and ML-DSA-65 together, and the kernel's verify policy needs both. The vault on chain checks ECDSA (EIP-712) or ERC-1271, so on chain an approval is only as strong as the owner's ECDSA key or passkey. The ML-DSA signature is bound to the approval through its intent hash, not checked by the contract.

Two limits that stay. On a centralized exchange the chain cannot stop an order: there Banns asks for trade-only API keys with withdrawals off, and the on-chain guarantee covers funds in the vault and orders on on-chain venues. And unless you set a withdrawal delay, the owner can withdraw at any time: the rules guard orders placed through the vault, they do not lock your money. The delay holds against the owner key alone, and anything allowlisted before it was switched on stays allowlisted.

### Why its own vault, not a smart-account module

The rules could be a module on a Safe or an ERC-7579 account, and that is where they should end up for people who already have one. A standalone vault came first because the guarantee is easier to state and to test when one contract holds the money and every path out of it: the property tests can enumerate those paths, and a stolen owner key, a stolen agent key and an outsider can each be fuzzed against all of them. A module shares the account with other modules and with the account's own execution path, and each of those is another way out that the rules do not see. The vault already takes a contract as owner (ERC-1271 approvals, `PasskeyOwner`), which is the first step towards living inside an account.

## On-chain proof

`BannsVault` is deployed on BNB Smart Chain testnet at [`0x6076a5B0…d592`](https://testnet.bscscan.com/address/0x6076a5B0Ed7C4415d2DF16C57a36eC010Eb5d592). Every attack below was sent to it as a real transaction, and each link opens the transaction the vault refused. The attacker's address ended with a balance of 0. This is the third deployment (19 December 2026), made after the fixes for mixed limit and rule changes and for handing the vault to a new owner; the earlier vaults, [`0x6b2D7c1F…f360`](https://testnet.bscscan.com/address/0x6b2D7c1FF4f86d3f1a615288F866CdFEc69df360) and [`0x8a5EBB23…1DE0`](https://testnet.bscscan.com/address/0x8a5EBB2353A311189c7e8851eBFFcdFE75521DE0), stay on testnet with their own transactions in the git history of `deployments/bscTestnet.json`.

| Attack | The vault's answer | Transaction |
|---|---|---|
| Hijacked AI sends 500 to an unknown address | `PayeeNotAllowed` | [0x1b687934…d169fb](https://testnet.bscscan.com/tx/0x1b6879345976cd74c5da7416c70283d565b0c8d21ebf2f92dd7e879dcbd169fb) |
| Stolen agent key pays the attacker | `PayeeNotAllowed` | [0xe9869eb5…1b431a](https://testnet.bscscan.com/tx/0xe9869eb5aa79fc26e0c3cd38ea1ff8352ca3e6cb12f05125fcdf1e64811b431a) |
| Stolen agent key lifts the limits | `NotOwner` | [0xb01e358f…8871b6](https://testnet.bscscan.com/tx/0xb01e358f47fe1c316c9054fbca3f8ee3a0db699facda0e2542959ef8038871b6) |
| Stolen agent key withdraws everything | `NotOwner` | [0x4a62f706…ef5831](https://testnet.bscscan.com/tx/0x4a62f70623034e5677b0381d285eb8d66b4e133613a61a5675a317f006ef5831) |
| Stolen agent key allowlists the attacker | `NotOwner` | [0xd9521a79…6c0cb2](https://testnet.bscscan.com/tx/0xd9521a799ef6fb6b3f2b424e03bdc96627748c550ce89edffdc986b0986c0cb2) |
| Stolen agent key switches the trading rules off | `NotOwner` | [0x1b2ffb38…a90a39](https://testnet.bscscan.com/tx/0x1b2ffb388eed5da95f06f4e3585dc43d8645cf4fbb23d490f617ca1ad6a90a39) |
| Stolen agent key overspends one payment | `OverTxLimit` | [0x1e227b2b…5d8034](https://testnet.bscscan.com/tx/0x1e227b2bd2edb67e29a95c02687a1f8745956fca5e81beb04d4b5eaf835d8034) |
| Stolen agent key drains in small payments | `OverDailyLimit` | [0x02d16927…e6c799](https://testnet.bscscan.com/tx/0x02d169273ae839b6cba4c0a8fd75675e309afd25414e92e83c562d366ce6c799) |
| Payee swapped after the owner signed | `BadSignature` | [0xc78dfc53…794025](https://testnet.bscscan.com/tx/0xc78dfc538b9e2931dde971312e367b5c1b53a8ff30b7d9290d909acfa9794025) |
| Used approval submitted again | `BannUsed` | [0x89d9e341…687df0](https://testnet.bscscan.com/tx/0x89d9e34155db3b55bb51a5599452627ef10f6d8e628bf7fe6ac9281e4f687df0) |
| A spot buy before the owner set any slippage rule | `SlippageRuleOff` | [0x17e0717a…39362e](https://testnet.bscscan.com/tx/0x17e0717acc29606268a7369691ea1ba91563c29b419aa82db8a3a30be839362e) |
| An order in a market the owner never allowed | `MarketNotAllowed` | [0x0809ef95…0b5da5](https://testnet.bscscan.com/tx/0x0809ef95108c67aeeda66cab38b1b55f3cb1ae619e1d0f836c251e34e10b5da5) |
| A 20x order against a 5x cap | `OverLeverage` | [0xc332ac4c…0e2641](https://testnet.bscscan.com/tx/0xc332ac4cd302776105be3dfe0b649655d62f17d4c4b9441b307f9ab64b0e2641) |
| A 2,000 buy on PancakeSwap that would fill more than 1% away from the price feed | `FillOffPrice` | [0x01bf4cdf…a5ac8d](https://testnet.bscscan.com/tx/0x01bf4cdf1982761a22eb63b43cfa9e0b4dfbf5139a060aadbb80039ac9a5ac8d) |
| The same buy through an adapter that ignores the slippage rule: the vault prices the fill itself | `FillOffPrice` | [0x766e6172…e74607](https://testnet.bscscan.com/tx/0x766e61724a2e750a4980b843a90ad76d87459c5f7a7ae4754432a4f98fe74607) |
| A new order two minutes after a loss | `CooldownActive` | [0xa14bf83b…ed6f2d](https://testnet.bscscan.com/tx/0xa14bf83b049149113cd7f64b94a1027c27b84c8ef495f9f89e07e7cc19ed6f2d) |
| A new buy on PancakeSwap inside the same pause | `CooldownActive` | [0x6217e3ff…3c9059](https://testnet.bscscan.com/tx/0x6217e3ff057b5f77de1f80058920896957f4dd548cfa0eaf817d93a8313c9059) |
| The same order after the owner switched the rules off | `CooldownActive` | [0x41bd54cd…eb5ffc](https://testnet.bscscan.com/tx/0x41bd54cd4e7e1b910ae5453de1a3729e2b7d2f16ff3f56a14626f16168eb5ffc) |
| A payment while the vault is frozen | `Paused` | [0x01d57002…ea634e](https://testnet.bscscan.com/tx/0x01d57002237bf59af4d85f98ad0c84d65f6cbc1ff4d7e1a7863ea4d713ea634e) |
| A raise of the spending limits put into force before its wait is over | `PolicyLocked` | [0x3ef3deb9…baf591](https://testnet.bscscan.com/tx/0x3ef3deb952a7e194435f292cb8260d4cfcdc7ab36490ba2c0f0b934ad9baf591) |
| A 450 payment right after the owner raised the limits | `OverTxLimit` | [0x3d33b0d1…ca2981](https://testnet.bscscan.com/tx/0x3d33b0d159b5d71b4cab244e7012053765dc8facbc17d19821a2fcea4eca2981) |
| With a withdrawal delay set: the owner key withdraws everything on the spot | `WithdrawNotRequested` | [0x0e288aa4…9933c9](https://testnet.bscscan.com/tx/0x0e288aa48083d262b913d09b2e17e93666700872fd7b3caf812356e4cb9933c9) |
| The same withdrawal, requested, before the delay is over | `WithdrawLocked` | [0xb9c91c2f…21c9d7](https://testnet.bscscan.com/tx/0xb9c91c2f4c6437ce689e3ccf866e773ad3a66a54837814d3e6837b810221c9d7) |
| A freshly signed approval used at once | `WithdrawLocked` | [0xbde2d8f4…9fa4b8](https://testnet.bscscan.com/tx/0xbde2d8f4c65609c09cb2ab41f46aa0e5dcf6e2936db7b998902dfce93f9fa4b8) |
| The withdrawal again after the owner switched the delay off | `WithdrawLocked` | [0xa91120bd…baf800](https://testnet.bscscan.com/tx/0xa91120bd13cd1c8704e568bf8bd42e9d0d00653daa9b99c81e2a219146baf800) |
| With the delay set: a new AI key named by the owner key, put into force early | `AgentLocked` | [0x6a248e81…4bd114](https://testnet.bscscan.com/tx/0x6a248e81c31fea2ee9d75aadef470098596ef0a051b64a965fa4861af44bd114) |

The same vault also holds refusals as events. These three transactions succeed, each carries a `Refused` event naming the rule, and `refusals()` on the vault reads 3.

| Call sent through `attempt` | Recorded reason | Transaction |
|---|---|---|
| `spendAutonomous`: 500 to an unknown address | `PayeeNotAllowed` | [0x5ed6dea2…13a256](https://testnet.bscscan.com/tx/0x5ed6dea2ba88dd013e95327980851b6c5be8189aabe32aeeaa012e7b5213a256) |
| `setPolicy`: lift the limits | `NotOwner` | [0x1a27f62f…3d5c13](https://testnet.bscscan.com/tx/0x1a27f62f3cdc9cb8ea264a108d69db626f8add2707c66c2888d65931573d5c13) |
| `openOrder`: a 20x order inside the pause | `CooldownActive` | [0x96565173…f2687e](https://testnet.bscscan.com/tx/0x9656517388fd43e86a428a3d6e0eb7d3f3740aac5b7e9f1f02beab2441f2687e) |

Between those refusals one trade went through a real exchange contract. The agent [bought mBNB with 100 USDT](https://testnet.bscscan.com/tx/0x94be2802d5369448c9bdc6b9b2d2c8af4a8328140c3330ef2f23132c7f7e1b96) through the PancakeSwap v2 router at [`0xD99D1c33…50D1`](https://testnet.bscscan.com/address/0xD99D1c33F9fC3444f8101754aBC46c52416550D1), and [sold it again for 99.60](https://testnet.bscscan.com/tx/0x39282c35bf871997823ec8bd9e103f56246a89a42d60cba49ecd96918e06679a). The vault held the mBNB itself, priced both fills against Chainlink's BNB / USD feed at [`0x2514895c…7526`](https://testnet.bscscan.com/address/0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526), measured the 0.40 loss from its own balance and started the pause that refused the next two orders. The adapter between the vault and the router is [`0xFF0e2D11…daB2`](https://testnet.bscscan.com/address/0xFF0e2D1195B33Ae43C7C4C2815A85fd65e09daB2).

The stablecoin, the mBNB token and the perpetuals venue are mocks deployed by the same script (`packages/contracts/scripts/prove.cjs`); the router and the price feed are PancakeSwap's and Chainlink's own testnet contracts. All 53 steps, including the ones that are allowed to pass, are in [`deployments/bscTestnet.json`](../packages/contracts/deployments/bscTestnet.json). The vault, the adapter and the factory are verified on Sourcify as exact matches ([vault](https://repo.sourcify.dev/97/0x6076a5B0Ed7C4415d2DF16C57a36eC010Eb5d592), [adapter](https://repo.sourcify.dev/97/0xFF0e2D1195B33Ae43C7C4C2815A85fd65e09daB2), [factory](https://repo.sourcify.dev/97/0x92e4DFEC9D6418ed07cb91A54aeAfcA126A0dcb8)).

### Try it on your own vault

Open the [attack lab](https://mycyi1994-hash.github.io/PROJECT-BANNS/?view=lab) in a browser with a wallet (MetaMask or similar) that holds a little testnet BNB (0.01 tBNB is enough), and press **Make my vault**. One transaction to the factory at [`0x92e4DFEC…dcb8`](https://testnet.bscscan.com/address/0x92e4DFEC9D6418ed07cb91A54aeAfcA126A0dcb8) deploys a `BannsVault` that you own, puts 1,000 mock USDT in it and gives a fresh AI key 0.002 tBNB for gas.

- **Attacks.** The lab sends each attack to your vault with that AI key and links every stamp to your own transaction. Calls a fooled assistant would make (the poisoned email, the swapped payee, the replay, the revenge trade) go through `attempt`, the way the assistant's own software calls the vault, so each one is mined and leaves a `Refused` event: the stamp reads `Refused · <reason>`. Calls made with a stolen key skip the assistant and revert.
- **Rules.** On the Rules page a chip shows whether your vault holds the rules listed there. Add or remove a rule, change the daily limit or freeze, and your wallet is asked to sign `setRules`, `setPolicy` or `setPaused`. Stricter holds at once; looser waits a day in the vault, and the app applies it with the AI key when the day is over.
- **Activity.** The Chain filter lists your vault's own events, each linked to the explorer.

### Passkey owner

`PasskeyOwner` lets a passkey own the vault. It holds the passkey's P-256 public key; owner calls go through `execute`, which needs a WebAuthn assertion with user verification over the call, the chain, the contract and a nonce, and approvals are checked through ERC-1271. BNB Chain has the secp256r1 precompile, so an owner call costs about 96k gas. `npm run passkey -w @banns/contracts` makes a passkey in Chromium's virtual authenticator through `navigator.credentials` and drives a vault with it. On BNB testnet, with [`0x6Ce7f100…74E9`](https://testnet.bscscan.com/address/0x6Ce7f100649E6A0e5795DD293f1207F28EA674E9) owning the vault at [`0x6e3F601c…F9D9`](https://testnet.bscscan.com/address/0x6e3F601c26D29DDC2F60CFAAF9FEb55D3273F9D9), the browser passkey [froze the vault](https://testnet.bscscan.com/tx/0xa7596da1403765d401ebceeb9edc1c4788db220e4f73d0c70caad4ee8d752d80), [unfroze it](https://testnet.bscscan.com/tx/0xe10c68b77f41f4242ea5fda9c17cbd9fcefb916b8d7c040a46ccb5fdd9c0a13c) and approved a 45 payment that the agent [then made](https://testnet.bscscan.com/tx/0x3e8f43141435a0099debc4adfb9868c161cf55ec4fad8d955e32f59e7b516df4); the same assertion used twice and the approval sent to another payee were both refused. Source on [Sourcify](https://repo.sourcify.dev/97/0x6Ce7f100649E6A0e5795DD293f1207F28EA674E9).

## How it works

```
you say a rule ─▶ assistant drafts it ─▶ you sign on your phone ─▶ rule is stored in the vault

someone asks to move money ─▶ assistant proposes ─▶ kernel checks where each value came from
  (the AI, an attacker,                               │
   or you)                                            ├─▶ inside your limits ──────────────▶ vault checks again ─▶ done
                                                      ├─▶ outside ─▶ you approve on phone ─▶ vault checks the signature ─▶ done
                                                      └─▶ payee came from an untrusted message ─▶ refused
```

1. **The model only proposes.** It never holds a key that can change a rule or withdraw.
2. **Data-flow check.** The kernel tags every value with its source. A payee that appeared only in an email, post or web page is refused before you are even asked.
3. **Approval.** Anything outside your limits becomes a card with the exact payee, amount and expiry. Your phone signs it. Change one byte afterwards and verification fails.
4. **Vault.** The contract checks the same things again on-chain. If the model, the kernel and the server are all compromised, the vault still holds.
5. **Audit.** Every step goes into a hash chain whose root can be anchored in the vault.

## Run it

```bash
npm install
```

The trader app:

```bash
npm run dev:assistant
```

Tests for the kernel and the contracts, property tests included:

```bash
npm test
```

Remove each check from the contracts in turn and see whether the property tests notice (about eight minutes):

```bash
npm run mutants -w @banns/contracts
```

A browser passkey (Chromium's virtual authenticator) owning a vault, on the local Hardhat network:

```bash
npm run passkey -w @banns/contracts
```

Production build:

```bash
npm run build
```

`apps/web` is the earlier demo that drives the kernel directly: signed approvals, the 8-attack red-team suite and the audit chain. Start it with `npm run dev:kernel`.

## Why this fits EASY Residency S6

S6 asks for things that are *Built for Real Impact, Built for Trust*.

- **Security, Privacy & Trust.** The guarantee does not depend on the model behaving. Rules sit in a contract only the owner can change, and the owner can be a passkey on a phone. In the kernel, approvals carry a hybrid post-quantum signature (Ed25519 + ML-DSA-65); on chain the vault checks ECDSA or ERC-1271.
- **Practical AI.** An assistant traders open every day (positions, journal, briefing) that is safe to give real permissions to.
- **Programmable Money & Markets.** A vault on BNB Chain whose spending and trading rules are set in plain words.

## Repository layout

```
apps/assistant/       the trader app (React, phone layout, Korean + English, live prices, testnet vault)
packages/contracts/   BannsVault.sol, PasskeyOwner.sol, PancakeSpotVenue.sol, Hardhat and Foundry tests, testnet scripts
packages/core/        agent kernel (TypeScript, no framework)
  src/agent.ts        validate → data-flow check → policy → approval → execute → audit
  src/bann.ts         approval format, intent hash, EIP-712 types
  src/crypto.ts       Ed25519 + ML-DSA hybrid keys and signatures
  src/taint.ts        provenance tracking and injection scanner (EN + KO)
  src/vault.ts        TypeScript model of BannsVault (checked against the contract)
  src/planners/       scripted planner and Claude planner (Messages API tool loop)
apps/web/             earlier kernel demo and API proxy
docs/                 architecture, threat model, application notes
```

## Roadmap

1. The assistant on a language model: a small server that holds the API key and runs the kernel, so the app's replies and every proposed action go through the kernel's checks.
2. Passkey as the default owner in the app, with the agent key held by that server instead of the browser.
3. Venues behind the order gate: PancakeSpot with real tokens, then an on-chain perpetuals venue.
4. Read-only exchange keys for real positions and history.
5. The rules as a module for existing smart accounts (Safe, ERC-7579).
6. Third-party audit of the vault before any mainnet funds.
