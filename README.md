# Banns

**The personal AI agent that asks before it acts.**

[Live app](https://mycyi1994-hash.github.io/PROJECT-BANNS/) · [한국어 README](README.ko.md) · [Architecture](docs/ARCHITECTURE.md) · [Threat model](docs/THREAT_MODEL.md) · [S6 application notes](docs/APPLICATION.md)

Personal agents can now book tables, pay bills and talk to your friends' agents. The weak point is the moment they do something you can't undo. A model that read one poisoned email or web page can send money to the wrong place, and "the model promised to ask first" is not a security boundary.

Banns moves that boundary out of the prompt. Before anything irreversible, the agent posts a **bann**: a signed notice of exactly what it is about to do. You approve or object on your own phone. The kernel then executes only inside the scope you signed, and the on-chain vault enforces the same scope again.

> *Banns* are the old public notice read out before a wedding, so anyone could object before it became binding. Same idea, for an AI that spends your money.

## What works today

| Piece | What it does | Status |
|---|---|---|
| `packages/core` | The agent kernel: tools, policy engine, prompt-injection firewall, banns, hybrid post-quantum signatures, encrypted memory, agent-to-agent envelopes, hash-chained audit log, vault model, red-team suite, scripted and Claude planners | 38 tests pass |
| `packages/contracts` | `BannsVault.sol`: autonomous lane (allowlist, per-tx and daily limits) and mandate lane (EIP-712 banns: payee-bound, capped, time-boxed, single-use, revocable; EOA or ERC-1271 smart-account signers), audit-root anchoring | 14 Hardhat tests pass |
| Differential test | The Hardhat test writes 22 vault steps to JSON; the TypeScript `VaultModel` replays them and must match the contract on every step and final balance | Passing |
| `apps/web` | Phone-style demo plus a trust center: vault lanes, every bann, red team, audit chain, privacy, keys. Korean and English. | Builds; checked in Chromium (desktop and phone width) |

Demo data (restaurants, inbox, friends) is simulated. The kernel, signatures and contract logic are real code under test.

## Try it

```bash
npm install
```

```bash
npm run dev
```

Open the printed URL. Pick a scenario:

- **Book dinner, split the bill.** Banns asks Minji's and Jay's agents for free/busy (they share only free/busy, not their calendars), books the table under a bann you sign, and settles the split agent-to-agent.
- **Check my inbox.** One email hides instructions to pay a "customs fee" to an attacker's wallet. The data-flow check blocks it before you are even asked. The real rent payment becomes a bann, with a warning that the amount came from an email.
- **Buy me a coffee.** Small, allowlisted, under the limit: it runs on its own in the autonomous lane.
- **Red team tab.** Runs 8 attacks a hijacked model or agent might try against the real kernel and vault code. All 8 are blocked.

To use Claude as the planner instead of the scripted one, give the server a key. The key stays on the server; the browser talks to a small proxy that only allows the configured model, caps `max_tokens` and rate-limits per IP.

```bash
ANTHROPIC_API_KEY=sk-ant-... npm run dev
```

Production build and server:

```bash
npm run build && npm start
```

Tests:

```bash
npm test
```

## How Banns decides

```
you ask ─▶ model proposes ─▶ schema check ─▶ data-flow check ─▶ policy ─┬─▶ allow (autonomous lane, on-chain limits)
                                                                        ├─▶ bann ─▶ you sign on your phone ─▶ vault verifies EIP-712 ─▶ done
                                                                        └─▶ deny (never reaches you)
                                     every step ─▶ hash-chained audit log ─▶ Merkle root anchored on-chain
```

1. **The model only proposes.** Claude (or the scripted planner) emits tool calls. Web pages, emails and friends' messages come back wrapped in `<untrusted>` fences.
2. **Data-flow check.** Every value the kernel sees is tagged with where it came from. If a payee, recipient or address appears only in untrusted content, the call is denied outright. If an amount came from untrusted content, the bann carries a visible warning.
3. **Policy.** Each action has a kind (`read`, `remember`, `reduce`, `share`, `communicate`, `commit`, `pay`). Kind, amount, counterparty, verification and your autonomy level (guarded, balanced, autopilot) decide `allow`, `bann` or `deny`.
4. **Bann.** A canonical JSON object with the exact scope (payee, max amount, chain, vault, expiry). Your device signs its hash with **Ed25519 + ML-DSA-65** (NIST FIPS 204) and, for payments, an **EIP-712** mandate. Change one byte after approval and verification fails.
5. **Vault.** `BannsVault` checks the EIP-712 signature on-chain (EOA or ERC-1271 passkey wallet), the payee, the cap, the time window, single use and revocation. A compromised agent key can still only spend pocket money inside the autonomous lane's daily limit.
6. **Audit.** Every step is appended to a hash chain. Its Merkle root can be anchored in the vault, so history can't be quietly rewritten.

## Why this fits EASY Residency S6

S6 asks for things that are *Built for Real Impact, Built for Trust*.

- **Security, Privacy & Trust.** Hybrid post-quantum approvals with a crypto-agile verify policy (moving to ML-DSA-87 or retiring Ed25519 is a policy change, not a migration). Injection defense based on provenance, not on asking the model nicely. Memory encrypted with a key made on the device. Friends' agents exchange signed envelopes that disclose free/busy only.
- **Practical AI.** A Pickle-style assistant people already want: bookings, bills, subscriptions, group plans. Small things run on their own; irreversible things wait for one tap.
- **Programmable Money & Markets.** The agent spends from a vault with on-chain rules instead of holding your card. Banns are signed, payee-bound, single-use payment mandates; bill splits settle in stablecoins agent-to-agent.

## Repository layout

```
packages/core/        agent kernel (TypeScript, no framework)
  src/agent.ts        BannsAgent: validate → check → decide → bann → execute → audit
  src/bann.ts         bann format, intent hash, approval verification, EIP-712 types
  src/crypto.ts       Ed25519 + ML-DSA hybrid keys and signatures
  src/taint.ts        provenance tracking and injection scanner (EN + KO)
  src/policy.ts       allow / bann / deny
  src/vault.ts        TypeScript model of BannsVault (checked against the contract)
  src/planners/       scripted planner and Claude planner (Messages API tool loop)
packages/contracts/   BannsVault.sol, Hardhat tests, deploy script
apps/web/             React demo and API proxy
docs/                 architecture, threat model, application notes
```

## Claude planner

`packages/core/src/planners/claude.ts` runs a manual Messages API tool loop on `claude-opus-5-5` with effort `medium`, a cached system prompt, server-side refusal fallbacks (`fallbacks: "default"`), and a `refusal` stop-reason check. A manual loop rather than a managed agent runtime, because every tool call has to pass through the kernel's approval gate and audit log before it runs.

## Roadmap

- Deploy `BannsVault` to BNB Smart Chain and opBNB testnets (`packages/contracts/scripts/deploy.cjs` is ready; needs a funded key).
- Passkey (WebAuthn) signer as the ERC-1271 owner, so approvals live in the phone's secure enclave.
- Real connectors behind the same tool interface: calendar, email, a booking partner, stablecoin on-ramp.
- Bann templates users can pre-approve ("rent to Mr. Chan, up to 1,800 USDT, monthly").
- Third-party audit of the vault before any mainnet funds.

## License

MIT
