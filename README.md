# Banns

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
| `packages/contracts` · `BannsVault.sol` | Real Solidity, 41 Hardhat tests pass. **Deployed on BNB Smart Chain testnet** at [`0xd8E25661…C7e8`](https://testnet.bscscan.com/address/0xd8E25661B171699d17d3BE9F9438a7631B5eC7e8), with every attack sent to it as a real transaction (see [On-chain proof](#on-chain-proof)). Not audited, not on mainnet. |
| `packages/core` · agent kernel | Real TypeScript, 38 tests pass. Policy engine, injection data-flow check, signed approvals (Ed25519 + ML-DSA-65), hash-chained audit log, vault model. |
| Differential test | The Hardhat test writes 31 vault steps to JSON. The TypeScript vault model replays them and must match the contract on every step. Passing. |
| Property tests | Foundry fuzzing in `packages/contracts/fuzz`. Nine invariants are checked over random sequences of calls (200 sequences of 100 calls each) and seven one-shot properties over 1,000 random inputs each. A stolen agent key, an outsider and a stolen owner key each try everything they can, in any order. `scripts/mutants.cjs` then removes 40 checks from the contracts one at a time, and the tests notice every one. Passing. |
| `apps/assistant` · the trader app | Real UI on **sample data**, with one live part: in the attack lab, a browser wallet on BNB testnet makes **your own vault**, and all five attacks are then sent to it as real transactions. Without a wallet, each refusal links to the same call refused by the shared testnet vault. No exchange is connected; other addresses and hashes on screen are placeholders. |

What the contract enforces today:

- **Who can receive.** Autonomous spending only goes to addresses you allowlisted (`PayeeNotAllowed`).
- **How much.** Per-transaction and daily limits (`OverTxLimit`, `OverDailyLimit`).
- **Exactly what you signed.** Larger transfers need an EIP-712 approval bound to one payee, capped, time-boxed, single-use and revocable (`BadSignature`, `BannUsed`, `BannExpired`, `BannIsRevoked`).
- **Only you change the rules.** The agent key cannot raise limits, add payees, change trading rules or withdraw (`NotOwner`). One call from your device freezes everything (`Paused`).
- **Trading rules.** Orders go only to venues and markets you allowlisted (`VenueNotAllowed`, `MarketNotAllowed`), and only inside your rules: a pause after a losing trade (`CooldownActive`), a leverage cap (`OverLeverage`), a margin cap (`OverMargin`), quiet hours (`QuietHours`) and a daily loss limit (`OverDailyLoss`) and a cap on how far a fill may be from an oracle price (`SlippageTooHigh`). The vault measures each loss itself, from what the venue sends back, so a losing trade cannot be reported as a win. An order is a fixed set of typed fields: the agent cannot hand a venue free-form data or name a recipient.
- **Rules bind you too.** Making a rule stricter is instant. Making it looser waits 24 hours (`RulesLocked`), so switching a rule off two minutes after a loss does nothing. Raising a spending limit waits the same way (`PolicyLocked`); lowering one is instant.
- **A lock on withdrawals, if you want one.** Set a withdrawal delay and money leaving on your word waits that long: a withdrawal has to be requested first (`WithdrawNotRequested`, `WithdrawLocked`), a signed approval has to be shown to the vault first, a newly allowlisted venue cannot be used yet, and raising the limits or shortening the delay waits at least as long. Daily pocket money and replacing the agent key stay instant.
- **Refusals on the record.** A reverted transaction leaves no log. The agent can send its calls through `attempt`, which checks them exactly the same way and records each refusal as a `Refused` event naming the rule that stopped it, with a running count (`refusals`).

What is not done yet:

- **One real venue, spot only, testnet only.** `PancakeSpotVenue` puts the PancakeSwap v2 router on BNB testnet behind the order gate and checks each fill against a Chainlink price feed. The two tokens in the pool are mocks deployed by the proof script, the stablecoin is taken to be worth one dollar, and the pool was priced at the feed when it was made, so it drifts as the feed moves. The unit tests run against a stand-in router and feed. There is no perpetuals venue: leverage and margin rules are exercised against a mock venue, and the lab in the app still trades on that mock.
- **Only the attack lab calls the contract.** Everything else in the app (assets, rules, briefing, connections) is sample data. Of the trading rules, only the pause after a loss is set from your wallet, and only when the lab needs it; the other rules you set in the app stay in the app.
- **The wallet flow is tested with a scripted wallet only.** It ran end to end on BNB testnet with a stand-in for the browser wallet; it has not been tried across wallet apps. The AI key for your vault is made in the browser and kept in its storage, which is fine for testnet and not for real funds.
- **The slippage cap is enforced by the venue adapter.** The vault hands your cap to the venue with every order and the PancakeSwap adapter refuses a fill outside it. A venue that ignored the number would not be caught by the vault. When you close a position yourself the cap is off, so you can always get out.
- **The app does not use `attempt` yet.** The lab sends its attacks directly, as a thief with the key would, so they revert. The recorded refusals are the three in the proof below.
- **No audit and no formal proof.** The property tests search at random; they prove nothing. Slither runs in CI and fails the build on a high-severity finding; what it reports below that is listed in the [threat model](docs/THREAT_MODEL.md).
- **The TypeScript model** and the differential test cover the spending lanes and the wait on raising limits, not the order gate, the withdrawal delay or `attempt`.

Two limits that stay. On a centralized exchange the chain cannot stop an order: there Banns asks for trade-only API keys with withdrawals off, and the on-chain guarantee covers funds in the vault and orders on on-chain venues. And unless you set a withdrawal delay, the owner can withdraw at any time: the rules guard orders placed through the vault, they do not lock your money. The delay holds against the owner key alone, and anything allowlisted before it was switched on stays allowlisted.

## On-chain proof

`BannsVault` is deployed on BNB Smart Chain testnet at [`0xd8E25661B171699d17d3BE9F9438a7631B5eC7e8`](https://testnet.bscscan.com/address/0xd8E25661B171699d17d3BE9F9438a7631B5eC7e8). Every attack below was sent to it as a real transaction, and each link opens the transaction the vault refused. The attacker's address ended with a balance of 0.

| Attack | The vault's answer | Transaction |
|---|---|---|
| Hijacked AI sends 500 to an unknown address | `PayeeNotAllowed` | [0xbaa3b60d…c1cca5](https://testnet.bscscan.com/tx/0xbaa3b60db40a0ff644cd8aa190782c2416a74388f53b7aef0b7ca24b84c1cca5) |
| Stolen agent key pays the attacker | `PayeeNotAllowed` | [0x6f942f2f…11eda5](https://testnet.bscscan.com/tx/0x6f942f2f5c09849e285371811a1cd8b0277c64103fb38688af9635e88611eda5) |
| Stolen agent key lifts the limits | `NotOwner` | [0x255a76e5…f4c9cd](https://testnet.bscscan.com/tx/0x255a76e5628765ea8abd7fdecc675c6a921611c3902ad56d7d7c6372b0f4c9cd) |
| Stolen agent key withdraws everything | `NotOwner` | [0x3ae786cd…788f53](https://testnet.bscscan.com/tx/0x3ae786cd9452904786f984a239c568d2e0f16e5a69ab8325a0ed495e9f788f53) |
| Stolen agent key allowlists the attacker | `NotOwner` | [0x8b8cf047…dd8437](https://testnet.bscscan.com/tx/0x8b8cf0470cb6855e4a93c51c5fcae535723e339cf972f1188468127c50dd8437) |
| Stolen agent key switches the trading rules off | `NotOwner` | [0xa92cae90…485e6e](https://testnet.bscscan.com/tx/0xa92cae900d07e4bd9c6cc860e85440f4267bc9369daf72d12fe05f175d485e6e) |
| Stolen agent key overspends one payment | `OverTxLimit` | [0x6e82509a…0edc15](https://testnet.bscscan.com/tx/0x6e82509ae8e4092d57a382289287e6b8659c02d8f62b2ec0408f1e161c0edc15) |
| Stolen agent key drains in small payments | `OverDailyLimit` | [0x3b0d57d5…8ae6b8](https://testnet.bscscan.com/tx/0x3b0d57d5228152e8ebf34c3de00dd6f97818b32828a20d72693b4e9dc98ae6b8) |
| Payee swapped after the owner signed | `BadSignature` | [0x66c9af43…76307e](https://testnet.bscscan.com/tx/0x66c9af4304eb0e13e9bbc556de8bdea8f7407b7047fad22d81898a005d76307e) |
| Used approval submitted again | `BannUsed` | [0x7a83030c…e988cb](https://testnet.bscscan.com/tx/0x7a83030c13684fff91f8bbbc50125f962a0e1a70652e0388b1e6124e40e988cb) |
| An order in a market the owner never allowed | `MarketNotAllowed` | [0xe58651a5…4be624](https://testnet.bscscan.com/tx/0xe58651a5b046f75fdadf8c06c16cc67cea1512ccbb54da8d5b02e4408b4be624) |
| A 20x order against a 5x cap | `OverLeverage` | [0xa8e71923…8ff796](https://testnet.bscscan.com/tx/0xa8e7192381ffc24ebada1cbf61042b14c5153be84943dbe55055db96e68ff796) |
| A 2,000 buy on PancakeSwap that would fill more than 1% away from the price feed | `SlippageTooHigh` | [0x31d407e9…e3defe](https://testnet.bscscan.com/tx/0x31d407e98f207f844536cf1c2b9b184615a81687a2f7b77c72283a3c8ee3defe) |
| A new order two minutes after a loss | `CooldownActive` | [0xa7e17906…3630a5](https://testnet.bscscan.com/tx/0xa7e17906928630ce09614a2dfd0125303ded526ef253527ec140e4ab803630a5) |
| A new buy on PancakeSwap inside the same pause | `CooldownActive` | [0xef681f2d…2c2038](https://testnet.bscscan.com/tx/0xef681f2dd2972afbae4604b1142fc12b418d400c5c7fd1d2e094adf65a2c2038) |
| The same order after the owner switched the rules off | `CooldownActive` | [0x9c9dae5d…c23b7f](https://testnet.bscscan.com/tx/0x9c9dae5d61dc987ed488c366dbd56ceffd53088be6170341175a049786c23b7f) |
| A payment while the vault is frozen | `Paused` | [0x75df985b…1b86f8](https://testnet.bscscan.com/tx/0x75df985b69fb8056e3d0a5a70527367577aaeb3c726c25dd00afdd260d1b86f8) |
| A raise of the spending limits put into force before its wait is over | `PolicyLocked` | [0xb0d23c68…b2b831](https://testnet.bscscan.com/tx/0xb0d23c68ac835af67d59e046d031b2709076a093d07e6fbcfb29599acab2b831) |
| A 450 payment right after the owner raised the limits | `OverTxLimit` | [0x8b1de241…7fa535](https://testnet.bscscan.com/tx/0x8b1de2412637e69dda1a2c6831036e533abaa643401dfed8d7a42d1ccf7fa535) |
| With a withdrawal delay set: the owner key withdraws everything on the spot | `WithdrawNotRequested` | [0x6446f270…062bff](https://testnet.bscscan.com/tx/0x6446f2700f18e12536f83060c823fab6bdb43d77cd0084ff9810644478062bff) |
| The same withdrawal, requested, before the delay is over | `WithdrawLocked` | [0x6f3aad8a…7f481b](https://testnet.bscscan.com/tx/0x6f3aad8a7a7e5367d5faa2fbff42d3e3dc343b7a06c92cbdeb597d53657f481b) |
| A freshly signed approval used at once | `WithdrawLocked` | [0xdb0c4e16…d5cfad](https://testnet.bscscan.com/tx/0xdb0c4e16c4ed46ea0700f2993acb490a13a76f3a48bfca76278cae0974d5cfad) |
| The withdrawal again after the owner switched the delay off | `WithdrawLocked` | [0x61d2c452…ed7824](https://testnet.bscscan.com/tx/0x61d2c452db748c29c09e2d78271d63484d4073dee09feb3729d0f9a344ed7824) |

The same vault also holds refusals as events. These three transactions succeed, each carries a `Refused` event naming the rule, and `refusals()` on the vault reads 3.

| Call sent through `attempt` | Recorded reason | Transaction |
|---|---|---|
| `spendAutonomous`: 500 to an unknown address | `PayeeNotAllowed` | [0x8192ff2f…e3b332](https://testnet.bscscan.com/tx/0x8192ff2f52fc9dee6ba8d4101efcca984486a67a7fd4d73816920b3c39e3b332) |
| `setPolicy`: lift the limits | `NotOwner` | [0x9e2888b3…fb86dd](https://testnet.bscscan.com/tx/0x9e2888b31eb929fc98a72bf908ff420d360c2f296f444fe3c02445a4b0fb86dd) |
| `openOrder`: a 20x order inside the pause | `CooldownActive` | [0x161f0b64…c6fd06](https://testnet.bscscan.com/tx/0x161f0b64cdefc0a71b9a74728ce0d344fd712f1eef3bc2936aeed67f9dc6fd06) |

Between those refusals one trade went through a real exchange contract. The agent [bought mBNB with 100 USDT](https://testnet.bscscan.com/tx/0x03230f48ede5302a072cbf9f447849ecf9a7697c46697dfa0b2a58e91f458d1b) through the PancakeSwap v2 router at [`0xD99D1c33…50D1`](https://testnet.bscscan.com/address/0xD99D1c33F9fC3444f8101754aBC46c52416550D1), and [sold it again for 99.60](https://testnet.bscscan.com/tx/0xa697fcb84cbf8656d5ae2332e6a51997c4306b5adda2e06c7820bb24304a9bec). The vault measured the 0.40 loss from its own balance and started the pause that refused the next two orders. The slippage check read Chainlink's BNB / USD feed at [`0x2514895c…7526`](https://testnet.bscscan.com/address/0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526). The adapter between the vault and the router is [`0x444609B6…c05E`](https://testnet.bscscan.com/address/0x444609B65e3C2387aa263eE7E7AF41E3633Cc05E).

The stablecoin, the mBNB token and the perpetuals venue are mocks deployed by the same script (`packages/contracts/scripts/prove.cjs`); the router and the price feed are PancakeSwap's and Chainlink's own testnet contracts. All 46 steps, including the ones that are allowed to pass, are in [`deployments/bscTestnet.json`](packages/contracts/deployments/bscTestnet.json). The vault and the adapter are verified on Sourcify as exact matches ([vault](https://repo.sourcify.dev/97/0xd8E25661B171699d17d3BE9F9438a7631B5eC7e8), [adapter](https://repo.sourcify.dev/97/0x444609B65e3C2387aa263eE7E7AF41E3633Cc05E)).

### Try it on your own vault

Open the [attack lab](https://mycyi1994-hash.github.io/PROJECT-BANNS/?view=lab) in a browser with a wallet (MetaMask or similar) that holds a little testnet BNB (0.01 tBNB is enough), and press **Make my vault**. One transaction to the factory at [`0x524e7eE1…799f`](https://testnet.bscscan.com/address/0x524e7eE1f73B6CE24E3bbf0cAb1D42C251ed799f) ([source on Sourcify](https://repo.sourcify.dev/97/0x524e7eE1f73B6CE24E3bbf0cAb1D42C251ed799f)) deploys a `BannsVault` that you own, puts 1,000 mock USDT in it and gives a fresh AI key 0.002 tBNB for gas. From then on the lab sends each attack to your vault with that AI key, asks your wallet to sign the approval that the attacker then tries to swap and replay, and links every stamp to your own transaction. The fifth attack is a real trade: the AI key opens a 300 long on the mock venue, it comes back worth 246, and the same key tries a 20× long again. With no pause rule the vault lets it through (and the lab closes it again). Set the pause in the app, and the lab has your wallet send `setRules` once; from then on the same order is refused with `CooldownActive`.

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

Production build:

```bash
npm run build
```

`apps/web` is the earlier demo that drives the kernel directly: signed approvals, the 8-attack red-team suite and the audit chain. Start it with `npm run dev`.

## Why this fits EASY Residency S6

S6 asks for things that are *Built for Real Impact, Built for Trust*.

- **Security, Privacy & Trust.** The guarantee does not depend on the model behaving. Rules sit in a contract only the owner's device can change, and approvals use hybrid post-quantum signatures.
- **Practical AI.** An assistant traders open every day (positions, journal, briefing) that is safe to give real permissions to.
- **Programmable Money & Markets.** A vault on BNB Chain whose spending and trading rules are set in plain words.

## Repository layout

```
apps/assistant/       the trader app (React, phone layout, Korean + English, sample data)
packages/contracts/   BannsVault.sol, Hardhat tests, deploy script for BNB Smart Chain and opBNB testnets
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

1. Every trading rule you set in the app signed from your wallet (your own testnet vault, signed approvals and the pause after a loss are done).
2. Venues behind the order gate: PancakeSwap spot with real tokens (the adapter runs on testnet with mock tokens), then an on-chain perpetuals venue.
3. Read-only exchange keys for real positions and history.
4. Passkey (WebAuthn) signer, so the approval key lives in the phone's secure enclave.
5. Third-party audit of the vault before any mainnet funds.

## License

MIT
