---
name: banns-tool-author
description: Add or change a tool in the Banns agent kernel (packages/core/src/tools.ts) without weakening its safety guarantees. Use when asked to give the Banns agent a new capability (a new connector, payment type, message channel, booking flow), or to change how an existing tool describes, scopes or executes an action.
---

# Adding a tool to Banns

Banns' promise is that the model can be wrong or tricked and the user still only loses what they signed for. Every tool is part of that promise. A tool that runs a side effect without a scope, or hides where a value came from, breaks it for every user. Work through these steps in order.

## 1. Choose the action kind

The kind decides which policy rules apply (`packages/core/src/policy.ts`). Pick the most dangerous thing the tool can do, not the usual case.

| Kind | Use for | Default under "balanced" |
|---|---|---|
| `read` | Fetching data with no side effect | allow |
| `remember` | Writing to the user's encrypted memory | allow |
| `reduce` | Actions that only shrink exposure (cancel, revoke, unsubscribe) | allow |
| `share` | Sending the user's data to another agent | allow for known friends within the disclosure policy, otherwise bann |
| `communicate` | Messages, emails, calls in the user's name | allow for known contacts with no warnings, otherwise bann |
| `commit` | Bookings, contracts, anything that creates an obligation | bann |
| `pay` | Moving money | autonomous lane if it fits, otherwise bann |

If a tool can both read and act, split it into two tools.

## 2. Write the schema tightly

- `additionalProperties: false` and every needed field in `required`.
- Prefer ids from a list the kernel controls (`place_id`, `subscription_id`, contact names) over free text addresses or amounts.
- The description is read by the model: say what the tool does and what it never does.

## 3. Implement `describe(args, ctx)` for every non-read tool

Return a `Description`:

- `title` and `summary` in the user's language via `msg(ctx.lang, key, vars)`. Add both `en` and `ko` strings to `packages/core/src/i18n.ts`. The user approves what they read here, so it must state the counterparty, the amount and the effect.
- `scope`: the machine-enforceable limit (`pay`: payee, `maxAmount`, chain, vault; `communicate`: recipient, channel, content hash; `share`: with, fields; `commit`: counterparty, reference). If the tool's effect isn't captured by the scope, the scope is wrong.
- `knownCounterparty` and `payeeVerified` from kernel data (contacts, verified merchants), never from the model's arguments alone.
- `autonomousLaneFits` only if the vault would accept the payment in the autonomous lane (allowlisted merchant, under the per-transaction limit and today's remaining budget). Use `laneFits()`.
- `checkArgs`: the values the data-flow check should trace. Include every identity value (payee address, recipient, phone number, URL) and every amount. Leave out values the kernel derived itself.

Throw an error for unknown ids rather than guessing.

## 4. Implement `run(args, ctx)` so it can't exceed the scope

- Payments go through `payFromVault()`. It uses the signed mandate when there is one and the autonomous lane otherwise, so the vault re-checks the scope on-chain.
- Use the approved arguments only. Never re-read the model's arguments or fetch a new counterparty inside `run`.
- Anything from outside (web pages, emails, other agents) goes in `observations` with a provenance record and `trusted: false`. The kernel scans it and fences it before the model sees it. Never paste outside text into `text`.
- `summary` (UI, localized) and `text` (model, English) describe what happened, including the transaction hash for payments.

## 5. Test it

Add cases to `packages/core/test/agent.test.ts`:

- The happy path produces the expected decision (`allow`, a bann, or autonomous lane).
- An injected identity value (put a payee or recipient only in an untrusted email or web page, then ask the tool to use it) is denied without a bann.
- An amount taken from untrusted content shows a `warn` on the bann.
- Changing the bann after approval fails verification.
- In Korean (`agent.lang = "ko"`) the title is Korean.

If the tool touches the vault, extend `packages/contracts/test/vectors.test.cjs` so the differential test covers it.

Run:

```bash
npm test
```

```bash
npm run typecheck
```

## 6. Red-team it

Ask: if the model were fully controlled by an attacker, what is the worst this tool could do without a new signature from the user? If the answer is more than "spend inside the autonomous lane" or "read data", go back to steps 1 and 3. If the tool adds a new attack, add it to `packages/core/src/redteam.ts` with both English and Korean descriptions.
