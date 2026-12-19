# Banns Night Watch · S6 demo and pilot

**Banns calls when a position crosses a limit you set. Ask what changed and how close you are now. Only you can trade.**

A trader can set the same BTC price alarm every night and still miss a change in their account. Night Watch tracks the gap between the mark price and the exchange’s estimated liquidation price. It rechecks before dialing, then checks again when the trader asks for an update.

## Run it

Use Node.js 24 and run `npm ci` followed by `npm run watch` at the repository root. Open [the local server](http://127.0.0.1:8787/). For English, open the top-right menu in Night watch and select English. For an offline demo, `npm run demo:watch` builds `apps/assistant/dist/Banns_Night_Watch_Demo.html`. [Setup and operating limits in Korean](../apps/server/README.md).

The offline demo opens on the original Banns Overview. Select Night watch below the character or open it from the sidebar, My rules or Connect. The hosted shortcut opens this same screen inside the phone. Use Back to return to Banns.

In chat, try “Wake me at 3% until 7 am.” Review the draft card. Edit the BTCUSDT rule to change its KST end time, threshold or call delay. Only the start button activates monitoring. To show the assistant following you across screens, start a simulation, select Breach, then return to chat. Leave the alert unanswered for 15 seconds to see the incoming call.

### What to show

| Step | What the reviewer can verify |
| --- | --- |
| Try a simulated call | The BTC mark holds at 87,400. The liquidation estimate moves from 82,156 to 85,652 (the same 0.2 BTC 15x long as the chat demo). The gap shrinks from 6% to 2%. The shortcut advances a 15-second wait. |
| Answer and confirm this call | The explanation uses the stored change. It does not speculate about why the estimate moved. |
| Move sample mark, then ask “How about now?” | The mark is now 99,000. The gap to 98,000 is 1,000 USDT or about 1.01%. |
| Say “Close it” | The call cannot place orders. |
| Stop the watch. Start a simulation, select Breach and then Recovery within 15 seconds | The gap recovers to 4.5%. The pending call is canceled. |
| Open Insights in an empty demo and try three example nights | Two interruptions might have been avoided by waiting 30 seconds. The change requires approval. The urgent 1% rule is unchanged. |

The demo is synthetic. An ordinary watch runs on server time. Phone drills use synthetic prices and a real, consenting test destination. Shadow mode reads a supported account without dialing. Live mode requires a push registration and a recent account check. Pilot scope is invite-only accounts on one multi-user server (each user has their own sealed phone number, key, call budget and watch; without `WATCH_USERS=on` the server still runs one owner per instance) and an isolated, single-asset, one-way BTCUSDT position on Binance USDⓈ-M.

## What is implemented

- A deterministic risk engine, Binance REST and WebSocket adapters, SQLite event history, Web Push, Twilio ConversationRelay and a Korean/English call interface. The current implementation uses a spoken call code and an authenticated app before sharing account details over the phone.
- A local intent classifier, with optional classification of ambiguous follow-ups by Anthropic's Claude Haiku (`apps/server/src/intent.ts`), with numbers masked and a 2.5-second local fallback. The language model cannot change permissions or invent a price in the spoken template. The night watch has no exchange order path.
- A three-condition drill, an event-level export without account IDs or prices, and a paired comparison tool. Simulated transports and local browser checks cover the end-to-end flow. The older on-chain vault is a separate project in this repository.

**Evidence boundary.** Real-account compatibility, phone pickup, accuracy over a carrier, actual push receipt, willingness to pay and retention still require field tests. There is no production service or paid checkout in this branch. The earlier audio-streaming cost model must be remeasured for ConversationRelay.

## Pilot protocol

The hypothesis is that a two-way call helps a trader understand a changing account faster than a fixed recording. The primary outcome is answering both questions correctly within 60 seconds of first crossing the threshold. Ask what changed at detection and whether the position is inside the limit now.

1. Recruit 12 consenting participants. Use synthetic account scenarios during waking hours. Run `npm run pilot:watch` for the schedule. A is push alone, B adds a fixed phone update and C allows follow-up questions. Each of the six orders is assigned twice. Give each participant their own invite and account on the server, with an empty rehearsal history.
2. Confirm push receipt on the intended device before starting. Use a 3% threshold and 15-second delay throughout. Start each trial with a safe baseline. Use comparable scenarios with balanced assignment across conditions. Record the exact timing of any simulated change. Avoid using the shortcut in a study.
3. Score the first answer in the app. Phone arms require confirmation of the call. Keep unanswered, failed and late trials in the denominator. Check spoken numbers against the underlying values independently and count any discrepancies. Do not move to live monitoring if a price is misread or disclosed before confirmation.
4. Export once after the three trials. Supply the files in participant order, for example `npm run pilot:watch -- /private/P01.json /private/P02.json`. The tool reports denominators, paired outcomes, missing answers and deviations from the schedule or push setup. Retain the allocation log separately. Report absent or incomplete participants even if the tool cannot pair their files.
5. A proposed threshold for a follow-up experiment is at least three more people succeeding in C than B out of 12, with no wrong numbers spoken. A daytime drill cannot establish that the product wakes a sleeping trader. Test nights separately with opt-in participants, and track voluntary reuse on a second night within seven days. Report incomplete follow-up separately.

These are proposed targets. No participant outcomes are claimed. Record observed costs, missed calls and failures alongside any positive results.
