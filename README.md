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

This is a prototype with no users yet. The table is the honest status.

| Piece | Status |
|---|---|
| `packages/contracts` · `BannsVault.sol` | Real Solidity, 23 Hardhat tests pass. **Not deployed to any network yet.** A script that deploys it to BNB testnet and sends every attack as a real transaction is ready and passes on a local chain. |
| `packages/core` · agent kernel | Real TypeScript, 38 tests pass. Policy engine, injection data-flow check, signed approvals (Ed25519 + ML-DSA-65), hash-chained audit log, vault model. |
| Differential test | The Hardhat test writes 22 vault steps to JSON. The TypeScript vault model replays them and must match the contract on every step. Passing. |
| `apps/assistant` · the trader app | Real UI on **sample data**. No exchange or wallet is actually connected, no transaction is sent, and the vault address and transaction hashes on screen are placeholders. |

What the contract enforces today:

- **Who can receive.** Autonomous spending only goes to addresses you allowlisted (`PayeeNotAllowed`).
- **How much.** Per-transaction and daily limits (`OverTxLimit`, `OverDailyLimit`).
- **Exactly what you signed.** Larger transfers need an EIP-712 approval bound to one payee, capped, time-boxed, single-use and revocable (`BadSignature`, `BannUsed`, `BannExpired`, `BannIsRevoked`).
- **Only you change the rules.** The agent key cannot raise limits, add payees, change trading rules or withdraw (`NotOwner`). One call from your device freezes everything (`Paused`).
- **Trading rules.** Orders go only to venues you allowlisted, and only inside your rules: a pause after a losing trade (`CooldownActive`), a leverage cap (`OverLeverage`), a margin cap (`OverMargin`), quiet hours (`QuietHours`) and a daily loss limit (`OverDailyLoss`). The vault measures each loss itself, from what the venue sends back, so a losing trade cannot be reported as a win.
- **Rules bind you too.** Making a rule stricter is instant. Making it looser waits 24 hours (`RulesLocked`), so switching a rule off two minutes after a loss does nothing.

What is not done yet:

- **No real venue.** The order gate is tested against a mock venue. Adapters for PancakeSwap and an on-chain perpetuals venue come next.
- **The app does not call the contract.** It models the same rules on sample data. Once the vault is on testnet, each refusal in the attack lab links to the same call refused by the deployed contract.
- **Raising a spending limit is instant** in the contract. The app shows a 24-hour wait for it; only trading rules have that wait on-chain.
- **The TypeScript model** and the differential test cover the spending lanes, not the order gate.

Two limits that stay. On a centralized exchange the chain cannot stop an order: there Banns asks for trade-only API keys with withdrawals off, and the on-chain guarantee covers funds in the vault and orders on on-chain venues. And the owner can always withdraw: the rules guard orders placed through the vault, they do not lock your money.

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

1. Deploy `BannsVault` to BNB Smart Chain testnet. `packages/contracts/scripts/prove.cjs` deploys it, sends every attack as a real transaction and writes the hashes the app links to; it needs a funded key.
2. Venue adapters behind the order gate: PancakeSwap, then an on-chain perpetuals venue.
3. First real connections in the app: a wallet that signs rules and approvals, read-only exchange keys.
4. Passkey (WebAuthn) signer, so the approval key lives in the phone's secure enclave.
5. Third-party audit of the vault before any mainnet funds.

## License

MIT
