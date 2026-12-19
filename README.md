# Banns

> **Night Watch pilot** · [Try the demo and review the S6 study](docs/NIGHT_WATCH_S6.md) · [Setup in Korean](apps/server/README.md)
>
> Run `npm ci` and `npm run watch` with Node.js 24. The default is a synthetic account and simulated call. This branch adds a read-only, single-owner watch. The hosted links and vault description below cover the earlier project.

**Your trading rules, kept by the chain. Even when the AI is fooled.**

[Live app](https://mycyi1994-hash.github.io/PROJECT-BANNS/) · [한국어 README](README.ko.md) · [Architecture](docs/ARCHITECTURE.md) · [Threat model](docs/THREAT_MODEL.md) · [S6 application notes](docs/APPLICATION.md)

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
| `packages/contracts` · `BannsVault.sol` | Real Solidity, 44 Hardhat tests pass. **Deployed on BNB Smart Chain testnet** at [`0x6b2D7c1F…f360`](https://testnet.bscscan.com/address/0x6b2D7c1FF4f86d3f1a615288F866CdFEc69df360), with every attack sent to it as a real transaction (see [On-chain proof](#on-chain-proof)). Not audited, not on mainnet. |
| `PasskeyOwner.sol` | A passkey (Face ID, fingerprint) as the vault's owner instead of a seed phrase. 5 Hardhat tests, plus a run with a real browser passkey that froze, unfroze and approved a payment on a testnet vault (see [Passkey owner](#passkey-owner)). The app does not use it yet. |
| `packages/core` · agent kernel | Real TypeScript, 38 tests pass. Policy engine, injection data-flow check, signed approvals, hash-chained audit log, vault model. The app does not run the kernel yet (see below). |
| Differential test | The Hardhat test writes 90 vault steps to JSON: spending, approvals, the order gate and trading rules, the withdrawal delay, and refusals through `attempt`. The TypeScript vault model replays them and must match the contract on every step, refusal count included. Passing. |
| Property tests | Foundry fuzzing in `packages/contracts/fuzz`. Nine invariants are checked over random sequences of calls (200 sequences of 100 calls each) and ten one-shot properties over 1,000 random inputs each. A stolen agent key, an outsider and a stolen owner key each try everything they can, in any order. `scripts/mutants.cjs` then removes 42 checks from the contracts one at a time, and the tests notice every one. Passing. |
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
- **No audit and no formal proof.** The property tests search at random; they prove nothing. Slither runs in CI and fails the build on a high-severity finding; what it reports below that is listed in the [threat model](docs/THREAT_MODEL.md).
- **Post-quantum signatures stop at the kernel.** Approvals in the kernel are signed with Ed25519 and ML-DSA-65 together, and the kernel's verify policy needs both. The vault on chain checks ECDSA (EIP-712) or ERC-1271, so on chain an approval is only as strong as the owner's ECDSA key or passkey. The ML-DSA signature is bound to the approval through its intent hash, not checked by the contract.

Two limits that stay. On a centralized exchange the chain cannot stop an order: there Banns asks for trade-only API keys with withdrawals off, and the on-chain guarantee covers funds in the vault and orders on on-chain venues. And unless you set a withdrawal delay, the owner can withdraw at any time: the rules guard orders placed through the vault, they do not lock your money. The delay holds against the owner key alone, and anything allowlisted before it was switched on stays allowlisted.

### Why its own vault, not a smart-account module

The rules could be a module on a Safe or an ERC-7579 account, and that is where they should end up for people who already have one. A standalone vault came first because the guarantee is easier to state and to test when one contract holds the money and every path out of it: the property tests can enumerate those paths, and a stolen owner key, a stolen agent key and an outsider can each be fuzzed against all of them. A module shares the account with other modules and with the account's own execution path, and each of those is another way out that the rules do not see. The vault already takes a contract as owner (ERC-1271 approvals, `PasskeyOwner`), which is the first step towards living inside an account.

## On-chain proof

`BannsVault` is deployed on BNB Smart Chain testnet at [`0x6b2D7c1F…f360`](https://testnet.bscscan.com/address/0x6b2D7c1FF4f86d3f1a615288F866CdFEc69df360). Every attack below was sent to it as a real transaction, and each link opens the transaction the vault refused. The attacker's address ended with a balance of 0.

| Attack | The vault's answer | Transaction |
|---|---|---|
| Hijacked AI sends 500 to an unknown address | `PayeeNotAllowed` | [0x444eb87e…d62154](https://testnet.bscscan.com/tx/0x444eb87ead56516e784770ddcaec7e3eed1a783f3819b086477ddaf35cd62154) |
| Stolen agent key pays the attacker | `PayeeNotAllowed` | [0xc1f72fa6…230bf5](https://testnet.bscscan.com/tx/0xc1f72fa6eb14b53dee5fb786281f075a76f062824a9955b8cd85681be9230bf5) |
| Stolen agent key lifts the limits | `NotOwner` | [0xa74632f2…1611af](https://testnet.bscscan.com/tx/0xa74632f254a3e46cc86a7b696735ea2ca151b05aa6766a22912a6796961611af) |
| Stolen agent key withdraws everything | `NotOwner` | [0xa2203bf9…f3d542](https://testnet.bscscan.com/tx/0xa2203bf9aca5d18806f789cc4942cc8f19e1f97d5d87f06b50beca7f48f3d542) |
| Stolen agent key allowlists the attacker | `NotOwner` | [0xeb6f9389…3c663f](https://testnet.bscscan.com/tx/0xeb6f93892537cc12e9d36a2efa306a7c8ee84bb45298f742117d7e45da3c663f) |
| Stolen agent key switches the trading rules off | `NotOwner` | [0xfcba5ed3…fe6e76](https://testnet.bscscan.com/tx/0xfcba5ed39ce825e8a4629de7c1f13fe5d299130ac3e4e143242ed15f37fe6e76) |
| Stolen agent key overspends one payment | `OverTxLimit` | [0xf6dbc8a8…7902ed](https://testnet.bscscan.com/tx/0xf6dbc8a8a807e35ee99010dabe3a50d1d6bac02d682b344abe7bb09b887902ed) |
| Stolen agent key drains in small payments | `OverDailyLimit` | [0x2981ee33…8e1247](https://testnet.bscscan.com/tx/0x2981ee3324e4860507721c8a7dd18e84c0a6416ca6bbecdfa846e1030d8e1247) |
| Payee swapped after the owner signed | `BadSignature` | [0x99723ebc…c8d688](https://testnet.bscscan.com/tx/0x99723ebc72a5b0259e1fdb4455e131640475fbd20688f8eb7388d6bf44c8d688) |
| Used approval submitted again | `BannUsed` | [0x362f1a0f…935967](https://testnet.bscscan.com/tx/0x362f1a0f0f108ea77f88a28611d532a58678642e97417ba7a6187008f1935967) |
| An order in a market the owner never allowed | `MarketNotAllowed` | [0x30a83583…4bbc54](https://testnet.bscscan.com/tx/0x30a835833521909cad0a2d305d9bc49bbaa8635db4d9a40d6cde84b2fe4bbc54) |
| A 20x order against a 5x cap | `OverLeverage` | [0x6557b085…dbfbba](https://testnet.bscscan.com/tx/0x6557b0858b6720ffe88eb42da02d1e7c081d56f7b0e39cda82bf285612dbfbba) |
| A 2,000 buy on PancakeSwap that would fill more than 1% away from the price feed | `FillOffPrice` | [0xde5b8173…aad976](https://testnet.bscscan.com/tx/0xde5b8173465824f9ee4967f79c6cedc7d35bef6ce72b31e9c7fd916783aad976) |
| The same buy through an adapter that ignores the slippage rule: the vault prices the fill itself | `FillOffPrice` | [0xaa8a091e…958dbe](https://testnet.bscscan.com/tx/0xaa8a091ec7b002cb1fdf6f6271f97b7e58a719aadb375dd3456116b1d0958dbe) |
| A new order two minutes after a loss | `CooldownActive` | [0xe098390d…da9438](https://testnet.bscscan.com/tx/0xe098390de7b87071325119db27bfdf55f4335856bab3930bc1b621a477da9438) |
| A new buy on PancakeSwap inside the same pause | `CooldownActive` | [0x114ec6ab…a1f8f6](https://testnet.bscscan.com/tx/0x114ec6ab4c99409d3f46fa5ca3c5d96bd9aa86d0cf7e6b956c32b2e241a1f8f6) |
| The same order after the owner switched the rules off | `CooldownActive` | [0xf2275708…a33168](https://testnet.bscscan.com/tx/0xf22757087ba1285a239757caeaac97c67e55f3fab0e0336cd7282bb367a33168) |
| A payment while the vault is frozen | `Paused` | [0x78796964…744cf2](https://testnet.bscscan.com/tx/0x78796964dd4ce42ab780ba6daa17662cf5e5ee06f9e3166ec3fb4af8ce744cf2) |
| A raise of the spending limits put into force before its wait is over | `PolicyLocked` | [0xee1aa092…1990f4](https://testnet.bscscan.com/tx/0xee1aa09208e74b372781e4b1cf3ec052d70f54cc1768c974480654fad31990f4) |
| A 450 payment right after the owner raised the limits | `OverTxLimit` | [0xce242795…887eab](https://testnet.bscscan.com/tx/0xce24279562778da47a816ff77be3f9fe48998324206bdc7e9bec7fd0f5887eab) |
| With a withdrawal delay set: the owner key withdraws everything on the spot | `WithdrawNotRequested` | [0x4e4b4c8e…c7546c](https://testnet.bscscan.com/tx/0x4e4b4c8e34b643fe509d264ae47720d0e13ba85d6c755721898793412ac7546c) |
| The same withdrawal, requested, before the delay is over | `WithdrawLocked` | [0x8c65e427…3f0c88](https://testnet.bscscan.com/tx/0x8c65e42729ae7a551c1fca432508e323b2eb68192084d1896b71de9dd83f0c88) |
| A freshly signed approval used at once | `WithdrawLocked` | [0x639dfcbc…dd1b3e](https://testnet.bscscan.com/tx/0x639dfcbc5e18000430e5bd331407470f81acd3fbf00e799f2f20f69f9bdd1b3e) |
| The withdrawal again after the owner switched the delay off | `WithdrawLocked` | [0xe06991ea…f5edf9](https://testnet.bscscan.com/tx/0xe06991ead770192c234429f28af0340ab33957c0c832d93596e465e490f5edf9) |

The same vault also holds refusals as events. These three transactions succeed, each carries a `Refused` event naming the rule, and `refusals()` on the vault reads 3.

| Call sent through `attempt` | Recorded reason | Transaction |
|---|---|---|
| `spendAutonomous`: 500 to an unknown address | `PayeeNotAllowed` | [0xea0c78f5…676a54](https://testnet.bscscan.com/tx/0xea0c78f55244f2616c9e8507db0256d6d3fa5350a86873c2bbfb3b2fcb676a54) |
| `setPolicy`: lift the limits | `NotOwner` | [0xeb4e702d…311cce](https://testnet.bscscan.com/tx/0xeb4e702d9d88b38aa598e374502b9064bfb8f032e42be2a038b38fa1b7311cce) |
| `openOrder`: a 20x order inside the pause | `CooldownActive` | [0x04655b3c…6128cd](https://testnet.bscscan.com/tx/0x04655b3c21fab3449fb08033eacd708d61c104213bdb20ac1b1013cc956128cd) |

Between those refusals one trade went through a real exchange contract. The agent [bought mBNB with 100 USDT](https://testnet.bscscan.com/tx/0xb08a4a52df17d1377ff4cabe9e93f1a0c4a31111174e8d9737a8e06a255fdd39) through the PancakeSwap v2 router at [`0xD99D1c33…50D1`](https://testnet.bscscan.com/address/0xD99D1c33F9fC3444f8101754aBC46c52416550D1), and [sold it again for 99.60](https://testnet.bscscan.com/tx/0xddec61f8561072d4fe4ab2a2999a2a8e929e87299d7642c633577269fcfa7628). The vault held the mBNB itself, priced both fills against Chainlink's BNB / USD feed at [`0x2514895c…7526`](https://testnet.bscscan.com/address/0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526), measured the 0.40 loss from its own balance and started the pause that refused the next two orders. The adapter between the vault and the router is [`0xf9C0C153…068f`](https://testnet.bscscan.com/address/0xf9C0C1530C9D11ebBDAd57CF18E3eabc5E7D068f).

The stablecoin, the mBNB token and the perpetuals venue are mocks deployed by the same script (`packages/contracts/scripts/prove.cjs`); the router and the price feed are PancakeSwap's and Chainlink's own testnet contracts. All 49 steps, including the ones that are allowed to pass, are in [`deployments/bscTestnet.json`](packages/contracts/deployments/bscTestnet.json). The vault, the adapter and the factory are verified on Sourcify as exact matches ([vault](https://repo.sourcify.dev/97/0x6b2D7c1FF4f86d3f1a615288F866CdFEc69df360), [adapter](https://repo.sourcify.dev/97/0xf9C0C1530C9D11ebBDAd57CF18E3eabc5E7D068f), [factory](https://repo.sourcify.dev/97/0xdB61FB78Ae568e0ca5b0Df994ec14C862b016C40)).

### Try it on your own vault

Open the [attack lab](https://mycyi1994-hash.github.io/PROJECT-BANNS/?view=lab) in a browser with a wallet (MetaMask or similar) that holds a little testnet BNB (0.01 tBNB is enough), and press **Make my vault**. One transaction to the factory at [`0xdB61FB78…6C40`](https://testnet.bscscan.com/address/0xdB61FB78Ae568e0ca5b0Df994ec14C862b016C40) deploys a `BannsVault` that you own, puts 1,000 mock USDT in it and gives a fresh AI key 0.002 tBNB for gas.

- **Attacks.** The lab sends each attack to your vault with that AI key and links every stamp to your own transaction. Calls a fooled assistant would make (the poisoned email, the swapped payee, the replay, the revenge trade) go through `attempt`, the way the assistant's own software calls the vault, so each one is mined and leaves a `Refused` event: the stamp reads `Refused · <reason>`. Calls made with a stolen key skip the assistant and revert.
- **Rules.** On the Rules page a chip shows whether your vault holds the rules listed there. Add or remove a rule, change the daily limit or freeze, and your wallet is asked to sign `setRules`, `setPolicy` or `setPaused`. Stricter holds at once; looser waits a day in the vault, and the app applies it with the AI key when the day is over.
- **Activity.** The Chain filter lists your vault's own events, each linked to the explorer.

### Passkey owner

`PasskeyOwner` lets a passkey own the vault. It holds the passkey's P-256 public key; owner calls go through `execute`, which needs a WebAuthn assertion with user verification over the call, the chain, the contract and a nonce, and approvals are checked through ERC-1271. BNB Chain has the secp256r1 precompile, so an owner call costs about 96k gas. `npm run passkey -w @banns/contracts` makes a passkey in Chromium's virtual authenticator through `navigator.credentials` and drives a vault with it. On BNB testnet, with [`0x43c22F4D…2d7D`](https://testnet.bscscan.com/address/0x43c22F4DC3875026407952f1a23Ca7Da3eEF2d7D) owning the vault at [`0x3E718e19…87cF`](https://testnet.bscscan.com/address/0x3E718e19abEd0ED8F6E0463C2c388Aa4A6F287cF), the browser passkey [froze the vault](https://testnet.bscscan.com/tx/0x8fd1c6fd77746afaadc90b8a4c77bba20284eaa009e659f90c39c7e9e1584a4d), [unfroze it](https://testnet.bscscan.com/tx/0x8ac273a77e5c17a139e6f3d03885bd0a066407c3604bac542b158b0c6dba5bb8) and approved a 45 payment that the agent [then made](https://testnet.bscscan.com/tx/0xd159063ce8508ec3d6429475f4c5a79b561b97d8b778cdd81d7066b46ecd22d4); the same assertion used twice and the approval sent to another payee were both refused. Source on [Sourcify](https://repo.sourcify.dev/97/0x43c22F4DC3875026407952f1a23Ca7Da3eEF2d7D).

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

`apps/web` is the earlier demo that drives the kernel directly: signed approvals, the 8-attack red-team suite and the audit chain. Start it with `npm run dev`.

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

## License

MIT
