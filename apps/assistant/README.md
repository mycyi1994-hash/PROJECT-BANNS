# Banns assistant

Banns explains BTC futures liquidation risk in Korean and English. The responsive PWA has a mobile layout and a desktop sidebar. The initial theme follows the device. Select a simulated call or a conversation on the welcome screen.

```bash
npm run dev:assistant
```

## What is real and what is mock

The public build uses synthetic accounts for the watch and trade journal. A public ticker can scale the demo price. The offline export uses a fixed sample. The hosted server marks its own HTML so installed shortcuts retain the same account mode.

| Surface | Data and permissions |
| --- | --- |
| Watch | The simulation never dials. A rehearsal uses a synthetic position and a real consenting phone. Shadow reads without dialing. Live mode can call and cannot place exchange orders. |
| Conversations | Local demos use the rule-based assistant. Server conversations are isolated by account and thread. They are retained for 30 days on the server. Private mode is local only. |
| Account | A one-use invite plus a private sign-in key creates a watch account. A wallet signature is required for a separate vault account. Only the server setup accepts real read-only exchange credentials. |
| Vault | Rules are simulated until a wallet is connected. The testnet pause control waits for a receipt and verifies the actual pause state. Demo spending is shown in USDC. The BSC testnet vault uses test USDT. |
| Briefing and notifications | Server schedules use the account timezone. Web Push needs permission and registration. Sample inbox entries, journal data and trade reports are labeled separately. |

See the [server guide](../server/README.md) for account prerequisites and the [pilot guide](../../docs/NIGHT_WATCH_S6.md) for the test protocol.

## Screens

| Screen | What it shows |
| --- | --- |
| Welcome | A simulated incoming call or a conversation about a trade |
| Home | Current watch status, acknowledgment and the most recent 18 hours |
| Watch | Threshold, end time, delay and contact mode. Saving a rule does not arm it. |
| Watch history and insights | Trigger, dispatch and acknowledgment readings, ratings and delay comparisons |
| Chat | A position question, trade review or draft alert. Only the owner can activate a real watch. |
| Briefing | Morning summary and daily schedule on the multi-user server |
| Account | Invite, login, device push, phone verification and read-only exchange connection |
| Settings | Language, theme, briefing schedule, conversations and saved memories |
| Labs | Sample trading journal, weekly reports, policy experiments and optional testnet wallet |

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
