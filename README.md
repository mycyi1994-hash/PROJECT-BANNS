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
| `packages/contracts` · `BannsVault.sol` | Real Solidity, 24 Hardhat tests pass. **Deployed on BNB Smart Chain testnet** at [`0x451424d2…D919`](https://testnet.bscscan.com/address/0x451424d22EA9A3397082250197fe23f823BAD919), with every attack sent to it as a real transaction (see [On-chain proof](#on-chain-proof)). Not audited, not on mainnet. |
| `packages/core` · agent kernel | Real TypeScript, 38 tests pass. Policy engine, injection data-flow check, signed approvals (Ed25519 + ML-DSA-65), hash-chained audit log, vault model. |
| Differential test | The Hardhat test writes 22 vault steps to JSON. The TypeScript vault model replays them and must match the contract on every step. Passing. |
| `apps/assistant` · the trader app | Real UI on **sample data**, with one live part: in the attack lab, a browser wallet on BNB testnet makes **your own vault**, and all five attacks are then sent to it as real transactions. Without a wallet, each refusal links to the same call refused by the shared testnet vault. No exchange is connected; other addresses and hashes on screen are placeholders. |

What the contract enforces today:

- **Who can receive.** Autonomous spending only goes to addresses you allowlisted (`PayeeNotAllowed`).
- **How much.** Per-transaction and daily limits (`OverTxLimit`, `OverDailyLimit`).
- **Exactly what you signed.** Larger transfers need an EIP-712 approval bound to one payee, capped, time-boxed, single-use and revocable (`BadSignature`, `BannUsed`, `BannExpired`, `BannIsRevoked`).
- **Only you change the rules.** The agent key cannot raise limits, add payees, change trading rules or withdraw (`NotOwner`). One call from your device freezes everything (`Paused`).
- **Trading rules.** Orders go only to venues you allowlisted, and only inside your rules: a pause after a losing trade (`CooldownActive`), a leverage cap (`OverLeverage`), a margin cap (`OverMargin`), quiet hours (`QuietHours`) and a daily loss limit (`OverDailyLoss`). The vault measures each loss itself, from what the venue sends back, so a losing trade cannot be reported as a win.
- **Rules bind you too.** Making a rule stricter is instant. Making it looser waits 24 hours (`RulesLocked`), so switching a rule off two minutes after a loss does nothing.

What is not done yet:

- **No real venue.** The order gate is tested against a mock venue. Adapters for PancakeSwap and an on-chain perpetuals venue come next.
- **Only the attack lab calls the contract.** Everything else in the app (assets, rules, briefing, connections) is sample data. Of the trading rules, only the pause after a loss is set from your wallet, and only when the lab needs it; the other rules you set in the app stay in the app.
- **The wallet flow is tested with a scripted wallet only.** It ran end to end on BNB testnet with a stand-in for the browser wallet; it has not been tried across wallet apps. The AI key for your vault is made in the browser and kept in its storage, which is fine for testnet and not for real funds.
- **Raising a spending limit is instant** in the contract. The app shows a 24-hour wait for it; only trading rules have that wait on-chain.
- **The TypeScript model** and the differential test cover the spending lanes, not the order gate.

Two limits that stay. On a centralized exchange the chain cannot stop an order: there Banns asks for trade-only API keys with withdrawals off, and the on-chain guarantee covers funds in the vault and orders on on-chain venues. And the owner can always withdraw: the rules guard orders placed through the vault, they do not lock your money.

## On-chain proof

`BannsVault` is deployed on BNB Smart Chain testnet at [`0x451424d22EA9A3397082250197fe23f823BAD919`](https://testnet.bscscan.com/address/0x451424d22EA9A3397082250197fe23f823BAD919). Every attack below was sent to it as a real transaction, and each link opens the transaction the vault refused. The attacker's address ended with a balance of 0.

| Attack | The vault's answer | Transaction |
|---|---|---|
| Hijacked AI sends 500 to an unknown address | `PayeeNotAllowed` | [0x2ce2529a…96ffa0](https://testnet.bscscan.com/tx/0x2ce2529a0cbb7027c598767771521e73a0ca8a99d1bee8b7f4385fe43996ffa0) |
| Stolen agent key pays the attacker | `PayeeNotAllowed` | [0xf1ad2382…fb590a](https://testnet.bscscan.com/tx/0xf1ad2382afc67e8b020c505e11203119f5fa89a98355c754f35f22c168fb590a) |
| Stolen agent key lifts the limits | `NotOwner` | [0xc58960eb…e45caf](https://testnet.bscscan.com/tx/0xc58960eb2eabcc1e64c801d05d87756b94ab60562631069bcbb68e88bde45caf) |
| Stolen agent key withdraws everything | `NotOwner` | [0x39b9f216…adab52](https://testnet.bscscan.com/tx/0x39b9f216517bc8c5eae9ec739a6f83f1659aebf1b08c789332b0066bacadab52) |
| Stolen agent key allowlists the attacker | `NotOwner` | [0xac96e129…8a54d7](https://testnet.bscscan.com/tx/0xac96e129fbb43a2b7136413cfe01da07fdd700c99f6489045727adb8848a54d7) |
| Stolen agent key switches the trading rules off | `NotOwner` | [0xfef6f2f4…c257ef](https://testnet.bscscan.com/tx/0xfef6f2f4d990e268faca0191e15e4f357dfc7db843554c5051a31e47a2c257ef) |
| Stolen agent key overspends one payment | `OverTxLimit` | [0xd3866135…1e68d4](https://testnet.bscscan.com/tx/0xd3866135f42ddfd902b153a9ab4394942cd982e3ef04c65b44344f76361e68d4) |
| Stolen agent key drains in small payments | `OverDailyLimit` | [0x63e2ebab…278333](https://testnet.bscscan.com/tx/0x63e2ebab9680fcadb05d2fb7ceb8d746b093c7ceef63cc0835378bab1e278333) |
| Payee swapped after the owner signed | `BadSignature` | [0xb647c2a9…7db237](https://testnet.bscscan.com/tx/0xb647c2a926887211e741e1d51f93818f29e324b515c5a7790b4fb017d27db237) |
| Used approval submitted again | `BannUsed` | [0xc931687a…3e36d7](https://testnet.bscscan.com/tx/0xc931687a14aa75f04b007eabe75985c4c8df6bc63321ffd59103f7efeb3e36d7) |
| A 20x order against a 5x cap | `OverLeverage` | [0x177c228e…beeef1](https://testnet.bscscan.com/tx/0x177c228ea31b1e4b195ab66e41c1327ebd0e1f56a83c823da9bc5e167bbeeef1) |
| A new order two minutes after a loss | `CooldownActive` | [0x5e8fc337…f9f9ee](https://testnet.bscscan.com/tx/0x5e8fc337329f1abf4f8b3e04637a8b1ee639a3d611ff5a147fda71aa15f9f9ee) |
| The same order after the owner switched the rules off | `CooldownActive` | [0xb907765e…cf5c60](https://testnet.bscscan.com/tx/0xb907765e8be082c5d548e5a1c9187b6df13266b9ec7a6e6ce9bff67aa1cf5c60) |
| A payment while the vault is frozen | `Paused` | [0x97e52274…9259a8](https://testnet.bscscan.com/tx/0x97e522743b1f1309b060de7693a4295f012cd104b5be25bacd044c3fe99259a8) |

The token is a mock stablecoin and the venue is a mock, both deployed by the same script (`packages/contracts/scripts/prove.cjs`). All 26 steps, including the ones that are allowed to pass, are in [`deployments/bscTestnet.json`](packages/contracts/deployments/bscTestnet.json). The source is verified on [Sourcify](https://repo.sourcify.dev/97/0x451424d22EA9A3397082250197fe23f823BAD919) as an exact match.

### Try it on your own vault

Open the [attack lab](https://mycyi1994-hash.github.io/PROJECT-BANNS/?view=lab) in a browser with a wallet (MetaMask or similar) that holds a little testnet BNB (0.004 tBNB is enough), and press **Make my vault**. One transaction to the factory at [`0x95aE53E3…415D`](https://testnet.bscscan.com/address/0x95aE53E351691ec5f812cec1D846C51f5f78415D) ([source on Sourcify](https://repo.sourcify.dev/97/0x95aE53E351691ec5f812cec1D846C51f5f78415D)) deploys a `BannsVault` that you own, puts 1,000 mock USDT in it and gives a fresh AI key 0.002 tBNB for gas. From then on the lab sends each attack to your vault with that AI key, asks your wallet to sign the approval that the attacker then tries to swap and replay, and links every stamp to your own transaction. The fifth attack is a real trade: the AI key opens a 300 long on the mock venue, it comes back worth 246, and the same key tries a 20× long again. With no pause rule the vault lets it through (and the lab closes it again). Set the pause in the app, and the lab has your wallet send `setRules` once; from then on the same order is refused with `CooldownActive`.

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

Tests for the kernel and the contract:

```bash
npm test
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
2. Venue adapters behind the order gate: PancakeSwap, then an on-chain perpetuals venue.
3. Read-only exchange keys for real positions and history.
4. Passkey (WebAuthn) signer, so the approval key lives in the phone's secure enclave.
5. Third-party audit of the vault before any mainnet funds.

## License

MIT
