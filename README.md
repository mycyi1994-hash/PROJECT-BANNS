# Banns

**An AI trading partner for thinking through decisions when you trade alone.**

[한국어](README.ko.md) · [Run the conversation server](docs/PARTNER.md) · [Application draft](docs/APPLICATION.md)

“Did resistance really break, or am I just afraid I'll miss the move?”

Bring a thesis to Banns. Separate your observations from your interpretation, look for a competing explanation, and keep a principle in your own words. You can start without an exchange account or wallet.

[Open the trading desk](https://mycyi1994-hash.github.io/PROJECT-BANNS/) · [Why BNB Chain](docs/APPLICATION.md#why-bnb-chain) · [Reproduce both reads](docs/BSC.md)

![Banns team desk](docs/evidence/desk.png)

[Open the pixel office](https://mycyi1994-hash.github.io/PROJECT-BANNS/?office=1) · [Five seats](docs/evidence/pixel-office.png) · [Ten seats](docs/evidence/pixel-ten.png) · [Team review](docs/evidence/pixel-meeting.png)

[Role workspace](docs/evidence/profile.png) · [Quote comparison](docs/evidence/pool.png) · [Mobile review](docs/evidence/review-mobile.png)

[Screen review in Korean](docs/UX-REVIEW.ko.md)

Start with a question, for example “How much USDT would I get for selling 10 WBNB?” The teammate picker and **Attach quote** are in the composer. The public demo estimates a sale against the attached reserves. It cannot price a buy or place an order. Choose **Compare prices** to open the larger table. Selecting a name focuses a request to that teammate. Use the arrow beside a name for their profile.

[Conversation](docs/evidence/conversation.png) · [Phone](docs/evidence/desk-mobile.png)

The desk compares four sell amounts against reserves from a single BSC block. Each row lists estimated output and price impact. Choose a size to compare other quotes against its average price. In the team review, mention two WBNB amounts to compare their average execution prices and the difference in percentage points. The source line shows the time and status of the read. Each role opens a workspace with instructions, its assigned tool and recent matching conversations. Write a separate draft for each analyst. For pool reviews, decide whether to attach the quote before opening chat.

Press Ctrl/⌘ K to search for a teammate or tool, then use the arrow keys and Enter. Select a desk to open its assigned tool or draft a one-to-one conversation. Use the arrow keys and Enter to select a seat. Open View settings to swap seats or undo the last swap. Choose Review with the selected teammate to include that person, then Edit attendees or switch to Pixel view. Open Manage team to change the team template. The small charts on each monitor are illustrative. Open the BSC control to distinguish a saved snapshot, a fresh RPC read and a failed refresh.

**Try it in one minute.** Open **Compare prices** and enter a WBNB amount. Refresh the pool, compare 1 and 100 WBNB, then bring one estimate into a team review. Save a decision, set review to Now and revisit it on the board. Vault proof checks two existing BSC testnet receipts. No wallet is required.

BNB Chain supplies the actual PancakeSwap pool reserves that determine the price for a given size. A separate BSC testnet vault demonstrates permissions enforced by a contract. The public team organizes up to ten review roles for one assistant. Chat is a simulation on GitHub Pages. All initial chain values are labeled saved observations. The pixel portraits are drawn in code.

## Start with a conversation

On x86-64 Linux, run `npm ci` and `npm run partner:local` to download the local model, install voice support and start the server. Use the invite printed in the terminal. No paid model key is required. See [setup and alternatives](docs/PARTNER.md).

1. **Talk** by voice or text. If a logged decision is ready to look back on, Banns brings it up first. Ask for the strongest counterargument or revisit a trade using only the information available at the time.
2. **Agent** shows what Banns is looking after and where each stands: decisions to revisit, principles to remember, the morning briefing and the night watch. A tool there compares the last closed Binance spot candle with the previous 20 bars.
3. **Records** lets you resume a conversation and add, edit or remove personal principles. A saved principle provides context and grants no trading authority.
4. **Log a decision** before the outcome is known. Record what could change your mind, set a review time and revisit the result from Home. Open a new discussion about the reasoning behind it.

The static app and the offline file use limited practice responses. Open-ended AI conversation requires the [personal server](docs/PARTNER.md). Long conversations with real users and a live model still need validation.

## Banns Wallet (testnet)

Get play money and open and close BTC, ETH, SOL and BNB perpetuals on [Aster](https://github.com/asterdex/api-docs)'s testnet. **No real money is involved.**

- The wallet line on the first screen gets the play money; the **Agent** tab shows the balance and the position.
- In **Trade**, an order goes out only after you drag the chart to the price at which you would be wrong. If the stop is refused, the position is closed at once.
- Right after a loss, or when your own note sounds like nerves, Banns fills the screen and says why. Rest ten minutes, talk, or send it anyway.
- Say an order in **Talk** ("long BTC $200 3x, stop 46,000") and Banns draws the entry and the stop on the chart and lays out an order card. Sending it is your tap. Without the price of being wrong there is no card: Banns asks for it first.
- What you say is done at once, in a voice turn, on a live call and in typing alike. With an order card up, "send it" places it, "close it" closes the position, "take a break" rests for ten minutes and "cancel" drops the card. Only a whole command acts ("help me close out this thought" closes nothing). Fixed rules decide what is done, never the model, and Banns reports the outcome in the exchange's own figures. A rushed order is still stopped first, and goes in only on "send it anyway".
- Banns sees more than candles (signed in to a server). Ask for walls, the liquidation map, funding, whales or on-chain readings and it looks them up before answering; walls and liquidation zones are drawn on the chart. The live book, funding, open interest, the long/short ratio and real liquidations come from OKX's public perpetual data; walls that have lasted for days across nine exchanges, large accounts' real positions and liquidation prices, Hyperliquid whales, MVRV and active addresses from NanoTrading's public data; stablecoin supply and DEX volume from DefiLlama; Bitcoin fees from mempool.space. The whole-market liquidation map is an estimate from open-interest growth with assumed leverage, and is labelled so. Exchange inflows and miner balances are not available, and Banns says so.
- **Records** keeps each trade beside the line you wrote going in.
- The wallet key and the order key are made on this device and never sent to the server. The order key cannot withdraw. They sit in browser storage, which is why this is not for real money.

## Optional tools

**Night watch.** Before bed you say "Wake me if BTC gets within 3% until 7 am" and confirm the rule. The server keeps reading your position. When the rule is crossed it waits the delay you chose (15 or 30 seconds), reads the account again, and calls if the position is still inside the rule. On the call you can ask:

- "Why did you call?" It tells you what changed since you set the rule, and says so when it cannot tell why.
- "How about now?" It reads the account again, gives the current gap, and says how far it moved since the first alert.
- "Is it better than before?" It compares with the moment you acknowledged, or with the first alert if you have not.
- "What's my leverage?" Size, entry, leverage and unrealised result come from the same fresh read.
- "My position?" It describes the position from a single reading. Calls are read-only. Banns cannot recommend or execute trades.
- "Got it." The alert is marked acknowledged, it says goodbye and hangs up, and the watch keeps running. A short "got it", "okay" or "알겠어" counts; one with a question or an order in it ("got it, what about now?") is answered as a question. Only local rules decide this, never the model. It calls once more only if the position newly gets within 1%.

Every number it speaks comes from that read, never from the language model. It asks you to type the 4-digit code you heard on the call into the app before it says anything about your account. You can also end the call and read the alert in the authenticated app. That keeps the watch active and leaves the alert unacknowledged.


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
| Live voice conversation (ElevenLabs hears and speaks, this server answers) | Real code. Tested end to end with stand-in services in a browser. **Not yet tried with a real ElevenLabs account, voice or latency** |
| Talking a trade through, habits, morning brief | Real code on the server, tested with a scripted model and synthetic fills. Not yet run with a real key on real fills |
| Multi-user pilot server and VPS deploy kit | Real code: invite sign-up, per-user sealed phone and key, text-message number check, call limits |
| Pilot | Protocol written. No participants and no outcomes yet |

Getting from here to a real call needs a paid Twilio account, a server with HTTPS, a Binance read-only key and a phone. The steps and the checks are in [docs/LIVE_CHECK.md](docs/LIVE_CHECK.md). Until that record exists, "real call" and "real account" stay unverified.

## Try it

Use Node.js 24. Run `npm ci` and `npm run dev` from the repository root for browser practice. For AI chat, [configure the personal server](docs/PARTNER.md) and run `npm run partner`.

Open **Agent → Night watch** or `?view=watch` for the [optional call exercise](docs/NIGHT_WATCH_S6.md). `npm run watch` starts the original watch server. `npm run dev:kernel` opens the separate policy lab.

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
