# Banns assistant

The phone app for Banns: an AI trading assistant whose rules are kept by an on-chain vault, not by the AI. You say a rule in plain words, sign it once, and the vault refuses anything that breaks it, even when the AI is fooled or a key is stolen.

White with BNB yellow, light and dark, Korean and English. On wide screens it renders inside a phone frame. It installs to the home screen as a PWA.

```bash
npm run dev:assistant
```

## What is real and what is mock

This app runs entirely in the browser on mock data. Nothing here touches a real exchange, wallet or chain yet.

| Part | State |
| --- | --- |
| Screens, flows, both languages | Built |
| Assistant replies | A local rule-based brain in `src/api.ts`. Set `VITE_BANNS_API_URL` and the same `ask()` call posts to `${url}/chat` instead |
| Prices, balances, positions | Seeded in `src/model.ts`, moved by a random walk in `src/store.tsx` |
| Approvals, receipts, tx hashes | Simulated. Hashes are random |
| Vault refusals | Simulated in the UI. `PayeeNotAllowed`, `OverDailyLimit`, `BadSignature`, `BannUsed`, `NotOwner` and `Paused` are real error names from `packages/contracts/contracts/BannsVault.sol`. `CooldownActive`, `OverLeverage`, `QuietHours` and `SecretRequest` are UI-only: the contract does not enforce those rules yet |
| Daily limit | Counts money that leaves your accounts. Swaps and margin stay inside them and do not use it. The UI applies it to transfers you approve too; in the current contract `dailyLimit` binds the agent path (`spendAutonomous`), and an owner-signed bann is bounded by its own `maxAmount` |
| Approval window | An approval request closes after 10 minutes in the UI, mirroring the bann's `validUntil` (`BannExpired`) |
| Exchange keys | The connect form never stores or sends what is typed |
| Emergency freeze | Maps to the contract's `setPaused`, which is owner-only and stops both lanes. In the UI the state is local |
| Pre-sign simulation | Worked out from local balances and rules. A live build would run the same call as `eth_call` against the vault |
| Trade journal, weekly report | Eleven seeded trades for last week in `src/journal.ts`. Closing a position in the app adds a real entry. The report and the share image are computed from those entries |
| What-if | Reprices local holdings and positions for a chosen move. Liquidation uses the same formula as the position card. A calculation, not a forecast |
| Notifications | An in-app inbox built from the activity log plus seeded market notices. No push is sent |
| Security score | Reads settings inside this app only |
| Offline | `public/sw.js` caches the shell after the first visit. It registers only in production builds on https and outside frames |

## Screens

| Screen | What it shows |
| --- | --- |
| Onboarding | Sign-in, name, experience, assets, risk, briefing time, daily limit, then the vault being created |
| Ask (home and chat) | Total and vault status at a glance, proposals built from your state, streamed answers with tappable next steps |
| Approval card | Hold to approve, then device signature, vault rule check and on-chain record, ending in a receipt |
| Refusal card | What was attempted, which rule stopped it and the contract error it reverted with |
| Today | What needs attention, upcoming events, watchlist, market mood, funding, last week's trading |
| Connect | Exchanges, wallets and DEXs with read-only or trade access. Withdrawal is always locked |
| Assets | Balance history, allocation, open positions with liquidation distance, holdings, by account |
| My rules | The vault, rules made from a sentence, a 24-hour timelock to remove one |
| Attack lab | Five attacks you can run against your own vault: poisoned email, stolen agent key, swap after approval, replay, revenge trade |
| Activity | Hash-linked log of approvals, refusals and rule changes, with a verify pass |
| Scheduled | Things the assistant will bring up on a time or a price |
| Companions | A full-screen character to talk to |
| Settings | Language, appearance, briefing time, notifications, security, data, install |
| Notifications | Refusals, approvals, market notices and reports in one inbox with unread marks |
| Trade journal | Every closed trade with the reason it was taken, a note, and planned versus off-plan results |
| Weekly report | Five story cards for the week, ending in rules that would have prevented the losses, plus a share image with an option to hide amounts |
| What-if | A slider for a market move that shows the new balance and where a position is liquidated. In Assets and as a chat answer |
| Security checkup | A score out of 100 with a one-tap fix for each gap |
| Tour | Eight steps that drive the real app: approve a transfer, watch a scam get refused, sign a rule |

Also across screens: emergency freeze (chat, My rules, Settings), rule packs signed with one hold, a simulation of the result inside each approval card, and tap-to-explain on terms in answers (off for experienced traders).

## Code map

| File | Role |
| --- | --- |
| `src/model.ts` | Domain types and seed data. A backend only has to return these shapes |
| `src/store.tsx` | App state, persistence, and what an approved action does to balances and rules |
| `src/api.ts` | The single place the app asks the assistant anything |
| `src/i18n.ts` | Korean and English, number and time formatting |
| `src/ui.tsx`, `src/cards.tsx` | Shared parts: sheets, charts, hold button, position and portfolio cards |
| `src/journal.ts`, `src/whatif.ts`, `src/inbox.ts` | Trade journal and week statistics, scenario repricing, notifications |
| `src/glossary.ts` | Plain-words definitions used by answers and by tap-to-explain |
| `src/theme.ts`, `src/install.ts` | Light and dark, home-screen install and the service worker |
| `src/Tour.tsx`, `src/Checkup.tsx` | Guided tour steps, security score checks |

## Credits

Typeface: [Pretendard](https://github.com/orioncactus/pretendard) (SIL OFL). Exchange, wallet and token marks: [web3icons](https://github.com/0xa3k5/web3icons) (MIT); each mark belongs to its owner.
