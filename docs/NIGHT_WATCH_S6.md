# Banns Night Watch · S6 demo and pilot

**Banns calls when a position crosses a limit you set. Ask what changed and how close you are now. Only you can trade.**

A trader can set the same BTC price alarm every night and still miss a change in their account. Night Watch tracks the gap between the mark price and the exchange’s estimated liquidation price. It rechecks before dialing, then checks again when the trader asks for an update.

## Run it

Use Node.js 24 and run `npm ci` followed by `npm run watch` at the repository root. Open [the local server](http://127.0.0.1:8787/). For English, open the top-right menu in Night watch and select English. For an offline demo, `npm run demo:watch` builds `apps/assistant/dist/Banns_Night_Watch_Demo.html`. [Setup and operating limits in Korean](../apps/server/README.md).

The offline demo opens on Home. Select Watch. On the public app, start from the invitation-free call or use the Watch tab. The local sample uses the prices below. The public demo may scale them to the latest BTC price. Look for **6% → 2% → about 1.01%**.

For a 90-second walkthrough, spend 15 seconds on the 3% rule, 25 on the first alert, 20 on the new reading and order refusal, then 15 on the proposed delay change in a separate empty demo. Use the last 15 seconds to describe the study and its limits. The BNB testnet vault is separate research into how delegated actions could be constrained. No vault is required for watch-only sign-up.

In chat, try “Wake me at 3% until 7 am.” Review the draft card. Edit the BTCUSDT rule to change its KST end time, threshold or call delay. Only the start button activates monitoring. To show the assistant following you across screens, start a simulation, select Breach, then return to chat. Leave the alert unanswered for 15 seconds to see the incoming call.

### What to show

Choose **Estimate moves** or **Mark falls** before the shortcut. The table uses the estimate scenario and the offline demo price. Both scenarios are synthetic. Neither establishes frequency or a cause. The optional four-digit practice is available only in the demo. **End call and read in app** closes the voice channel and shows the watch without confirming the alert. Real speech remains gated by a fresh call code.



| Step | What the reviewer can verify |
| --- | --- |
| Try a simulated call | The BTC mark holds at 87,400. The liquidation estimate moves from 82,156 to 85,652 (the same 0.2 BTC 15x long as the chat demo). The gap shrinks from 6% to 2%. The shortcut advances a 15-second wait. |
| Answer and tap **Yes, go ahead** (a real phone drill instead uses the four digits heard on the phone) | The explanation uses the stored change. It does not speculate about why the estimate moved. |
| Move sample mark, then ask “How about now?” | The mark is now 86,526. The gap to 85,652 is 874 USDT or about 1.01%. |
| Ask “My position?” | The call reads the position details from the same snapshot. It cannot recommend or execute trades. |
| Stop the watch. Start a simulation, select Breach and then Recovery within 15 seconds | The gap recovers to 4.5%. The pending call is canceled. |
| Open Insights in an empty demo and try three example nights | Two interruptions might have been avoided by waiting 30 seconds. The change requires approval. The urgent 1% rule is unchanged. |

The demo is synthetic. An ordinary watch runs on server time. Phone drills use synthetic prices and a real, consenting test destination. Shadow mode reads a supported account without dialing. Live mode requires a push registration and a recent account check. Pilot scope is invite-only accounts on one multi-user server (each user has their own sealed phone number, key, call budget and watch; without `WATCH_USERS=on` the server still runs one owner per instance) and an isolated, single-asset, one-way BTCUSDT position on Binance USDⓈ-M.

## What is implemented

- A deterministic risk engine, Binance REST and WebSocket adapters, SQLite event history, Web Push, Twilio ConversationRelay and a Korean/English call interface. The current implementation uses a spoken call code and an authenticated app before sharing account details over the phone.
- A local intent classifier, with optional classification of ambiguous follow-ups by Anthropic's Claude Haiku (`apps/server/src/intent.ts`), with numbers masked and a 2.5-second local fallback. The language model cannot change permissions or invent a price in the spoken template. The night watch has no exchange order path.
- A three-condition drill, an event-level export without account IDs or prices, and a paired comparison tool. Simulated transports and local browser checks cover the end-to-end flow. The older on-chain vault is a separate project in this repository.

**Evidence boundary.** Real-account compatibility, phone pickup, accuracy over a carrier, actual push receipt, willingness to pay and retention still require field tests. There is no production service or paid checkout in this branch. The earlier audio-streaming cost model must be remeasured for ConversationRelay.

## Pilot protocol

The hypothesis is that a two-way call helps a trader understand a changing account faster than a fixed recording. The primary outcome is answering both questions correctly within 60 seconds of first crossing the threshold. Ask what changed at detection and whether the current gap to liquidation is at or below the alert threshold.

1. Recruit 12 consenting participants. Use synthetic account scenarios during waking hours. Run `npm run pilot:watch` for the schedule. A is push alone, B adds a fixed phone update and C allows follow-up questions. Each of the six orders is assigned twice. Give each participant their own invite and account on the server, with an empty rehearsal history.
2. Confirm push receipt on the intended device before starting. Use a 3% threshold and 15-second delay throughout. Start each trial with a safe baseline. Use comparable scenarios with balanced assignment across conditions. Record the exact timing of any simulated change. Avoid using the shortcut in a study.
3. Score the first answer in the app. Phone arms require confirmation of the call. Keep unanswered, failed and late trials in the denominator. Check spoken numbers against the underlying values independently and count any discrepancies. Do not move to live monitoring if a price is misread or disclosed before confirmation.
4. Export once after the three trials. Supply the files in participant order, for example `npm run pilot:watch -- /private/P01.json /private/P02.json`. The tool reports denominators, paired outcomes, missing answers and deviations from the schedule or push setup. Retain the allocation log separately. Report absent or incomplete participants even if the tool cannot pair their files.
5. A proposed threshold for a follow-up experiment is at least three more people succeeding in C than B out of 12, with no wrong numbers spoken. A daytime drill cannot establish that the product wakes a sleeping trader. Test nights separately with opt-in participants, and track voluntary reuse on a second night within seven days. Report incomplete follow-up separately.

These are proposed targets. No participant outcomes are claimed. Record observed costs, missed calls and failures alongside any positive results.

### Independent check and follow-up

Both phone arms state the same threshold and current distance before their respective instructions. B directs the participant to the app. C accepts questions. Audit all 24 assigned phone trials, including failed delivery. Check what was actually heard against the corresponding readings. Count every incorrect number and any account detail heard before verification. Never assume an unchecked trial was accurate.

Run `npm run pilot:watch -- --audit /private/audit.json /private/P01.json … /private/P12.json` with all twelve paths in order. The audit file contains integer fields `reviewedCalls`, `wrongNumbers` and `disclosedBeforeVerification`. Missing audit data leaves the decision pending. The tool flags deviations and reports both directions of paired differences. A positive result only supports considering another study.

Recruit opt-in BTC perpetual traders through communities where the team has moderator permission. Record the actual channel, invitations, refusals and starts. Before an interview, document the founders’ relevant experience and access to those channels with evidence. Neither a distribution agreement nor participant outcomes are assumed.

Keep an aggregate follow-up sheet by cohort. Report eligible users, consented users, second voluntary night within seven days, missed calls, false alerts, paid continuations and incomplete follow-up. Record carrier minutes, speech fees, model usage and total cost per completed call alongside the total spend on failed calls. Separate stated willingness to pay from paid continuation. Keep participant identifiers and account details out of the repository.

### Measurement tools

See [the field protocol](FIELD_CHECK.ko.md) for data definitions and the optional paired intent audit. The comparison separates missed calls, switches to the app, code errors and question counts. A model label is not evidence of a correct answer. Use `npm run live:report -w @banns/server -- --hours 168 --aggregate` on the monitoring server for separate shadow and live counts, including watches with no crossings. Keep the resulting small-cohort data private. Use `npm run pilot:field -- /private/cohorts.json` for consented follow-up and reconciled billing data. Unknown costs leave contribution unreported.

The browser regression test uses only local assets and a simulated carrier. After `npm run build` and `npm run demo:watch`, run `python3 apps/server/test/call_browser.py` with Python Playwright installed. Set `CHROME_PATH` to use an existing Chromium executable.
