# Banns

**A voice teammate for traders. It talks a trade through with you, and keeps watch while you sleep.**

[Try it in the browser](https://mycyi1994-hash.github.io/PROJECT-BANNS/?view=watch) · [한국어](README.ko.md) · [Night watch demo and study design](docs/NIGHT_WATCH_S6.md) · [Setup (Korean)](apps/server/README.md) · [Real-call check](docs/LIVE_CHECK.md) · [Field protocol (Korean)](docs/FIELD_CHECK.ko.md)

Most people trade alone. A position that is going badly is hard to talk about: friends go quiet when the subject is your own trades, and a chart does not answer back. On a trading team you say it out loud ("I want to add here"), and someone asks why now, where you would be wrong, and how much you can stand to lose. That one question is often enough to cool your head and change direction.

Banns is meant to be that voice. It knows your position and your own trading record. It asks one question at a time. It does not tell you to buy or sell, and it cannot place an order.

## What it does

**Night watch.** Before bed you say "Wake me if BTC gets within 3% until 7 am" and confirm the rule. The server keeps reading your position. When the rule is crossed it waits the delay you chose (15 or 30 seconds), reads the account again, and calls if the position is still inside the rule. On the call you can ask:

- "Why did you call?" It tells you what changed since you set the rule, and says so when it cannot tell why.
- "How about now?" It reads the account again, gives the current gap, and says how far it moved since the first alert.
- "Is it better than before?" It compares with the moment you acknowledged, or with the first alert if you have not.
- "What's my leverage?" Size, entry, leverage and unrealised result come from the same fresh read.
- "Close it." It says it can only look on a call, and that orders are placed on your exchange.
- "Got it." The alert is marked acknowledged, it says goodbye and hangs up, and the watch keeps running. A short "got it", "okay" or "알겠어" counts; one with a question or an order in it ("got it, what about now?") is answered as a question. Only local rules decide this, never the model. It calls once more only if the position newly gets within 1%.

Every number it speaks comes from that read, never from the language model. It asks you to type the 4-digit code you heard on the call into the app before it says anything about your account. You can also end the call and read the alert in the authenticated app. That keeps the watch active and leaves the alert unacknowledged.

**Talking a trade through.** When a message sounds like a trade decision ("should I add?") or like tilt ("I need to win it back"), the assistant reads your position and your habits first. Then it asks one thing at a time: why now, where you would be wrong, how much you can lose. If you sound heated it suggests a break first. It does not predict prices or recommend a trade.

**Your own habits, from your own fills.** With a read-only key it reads 30 days of BTCUSDT fills and checks four fixed rules: re-entering within 30 minutes of a loss, sizing up after a loss, entries between midnight and 6 am that do worse than the rest, and holding losers twice as long as winners. Fewer than 5 closed trades means it says nothing.

**A morning brief.** It tells you how the night went: how long the watch ran, the closest the position came to your rule, the alerts and calls, and at most one habit.

## What is real and what is not

There are no users yet. Nothing below has been tried by a trader on a real night.

| Piece | Status |
|---|---|
| Watch engine (rule, delay, recheck, recall, close) | Automated tests with synthetic readings |
| Call flow (code check, questions, acknowledgment) | Real code. Tested with simulated carrier, exchange and browser. **Not yet tried over a real phone line** |
| Binance read-only connection | Real code. Keys with trading, transfer or withdrawal rights are refused before saving. **Not yet tried on a real account** |
| Question understanding on the call | Local rules first; unclear questions go to Claude Haiku with numbers masked, with a 2.5-second fallback to the local rules. Not yet measured over a carrier |
| Talking a trade through, habits, morning brief | Real code on the server, tested with a scripted model and synthetic fills. Not yet run with a real key on real fills |
| Multi-user pilot server and VPS deploy kit | Real code: invite sign-up, per-user sealed phone and key, text-message number check, call limits |
| Pilot | Protocol written. No participants and no outcomes yet |

Getting from here to a real call needs a paid Twilio account, a server with HTTPS, a Binance read-only key and a phone. The steps and the checks are in [docs/LIVE_CHECK.md](docs/LIVE_CHECK.md). Until that record exists, "real call" and "real account" stay unverified.

## Try it

`npm run dev` opens the trader assistant in development. `npm run dev:kernel` runs the separate policy research demo. Its optional model proxy caps requests per IP, enforces a 45-second timeout and defaults to 500 requests per UTC day per process (`BANNS_KERNEL_DAILY_REQUESTS`). Restarting resets the in-memory budget. Use `TRUST_PROXY=1` only behind a proxy that overwrites forwarded addresses. The multi-user pilot offers a wallet-free watch account with an invite and a private sign-in key. Wallet sign-in remains available for testnet vault accounts. Chat drafts a watch rule. Start each real watch explicitly in the app.


No keys and no phone needed. Node.js 22.13 or later (24 recommended), from the repository root:

```bash
npm ci
```

```bash
npm run watch
```

Open http://127.0.0.1:8787/. The account and the call are simulated. Press **Try a simulated call**, answer, press **Yes, go ahead**, and ask "Why did you call if the price did not move?" The [demo guide](docs/NIGHT_WATCH_S6.md) has the full 90-second walk-through. `npm run demo:watch` builds a single HTML file that runs offline.

## How the night watch decides to call

```
rule crossed ─▶ wait 15 or 30 s ─▶ read account again ─▶ still crossed? ─▶ call ─▶ code typed in app ─▶ answer questions
                    │                                                                       │
                    └─ back outside the rule, or you acknowledge in the app ─▶ no call
```

- One position for now: Binance USDⓈ-M BTCUSDT, isolated margin, one-way mode, long or short.
- The measure is the gap between the mark price and the exchange's estimated liquidation price, as a percentage of the mark. The rule is between 1% and 3%. Within 1% it skips the wait. If push is on, a notification goes out the moment the rule is crossed, before any call.
- Stale data (older than 5 seconds) is shown as "cannot watch", and no stale number is spoken.
- At most 5 calls per 24 hours, 120 seconds per call, and no automatic redial after a failure.
- After at least three rated alerts it can suggest a 30-second wait, if waiting would have avoided two or more calls you rated unneeded and no call you rated useful or late would have been lost. The change needs your approval.

## Modes

| Mode | Account | Phone |
|---|---|---|
| `demo` | Simulated | Simulated, in the app |
| `rehearsal` | Simulated | Real call to your phone |
| `shadow` | Your real account, read-only | No call. It records when it would have called |
| `live` | Your real account, read-only | Real call |

## Where the on-chain vault fits

Banns started as an on-chain vault on BNB Smart Chain testnet that holds trading and spending rules the AI cannot change. The night watch does not use it: it has no order path and never moves funds. The vault is where the assistant's money tools (sending to your own address, a spot order) run, on testnet only. Contracts, attack proofs and transactions are in [docs/VAULT.md](docs/VAULT.md).

## Repository layout

```
packages/watch/      night watch engine, session and call script (no I/O)
apps/server/         server: Binance read-only, Twilio calls, SQLite, push, chat, morning brief, pilot tools
apps/assistant/      the app (React, phone layout, Korean and English)
packages/agent/      assistant tools, habits, talk-it-through mode, testnet vault access
packages/core/       agent kernel: provenance check, policy, signed approvals, audit log
packages/contracts/  BannsVault and PasskeyOwner (Solidity, Hardhat and Foundry tests)
deploy/              VPS setup: systemd, Caddy, backups
docs/                demo and study design, real-call check, vault, architecture, threat model
```

## Tests

```bash
npm test
```

The suite generates contract vectors before checking the core, then runs fuzz, watch, agent, app and server tests. All run on simulated accounts and carriers. `npm run live:check -w @banns/server` checks real Binance, Twilio, server and Anthropic settings without placing a call or an order.

## License

MIT
