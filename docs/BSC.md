# Reproduce the BNB desk

[Desktop](evidence/desk.png) · [Mobile](evidence/desk-mobile.png) · [Team review](evidence/desk-review.png) · [Browser checks](evidence/desk-checks.txt)

The public page needs no key or wallet for the steps below. It opens with [timestamped observations](../apps/assistant/src/desk/snapshot.json). Refresh makes new public reads. An error keeps the previous observation marked as such. The offline HTML only uses the saved version.

## Mainnet liquidity

Open **BNB liquidity** and refresh. The [reader](../apps/assistant/src/desk/bsc.ts) checks chain 56, reads a finalized block and pins all four eth_call requests to that height. [BNB Chain RPC documentation](https://docs.bnbchain.org/bnb-smart-chain/developers/json_rpc/bsc-api-list/).

1. Resolve USDT and WBNB through the [PancakeSwap V2 factory](https://bscscan.com/address/0xca143ce32fe78f1f7019d7d551a6402fc5350c73).
2. Confirm the [pair](https://bscscan.com/address/0x16b9a82891338f9ba80e2d6970fdda79d1eb0dae), token0 USDT and token1 WBNB. Both assets in this pair have 18 decimals.
3. Read getReserves. For WBNB input a, WBNB reserve x and USDT reserve y, output in base units is `floor(9975 a y / (10000 x + 9975 a))`. Price impact compares execution to the fee-adjusted spot quote. The fee assumption is 25 basis points. Gas, routes, future state and transaction ordering are excluded.
4. Compare sizes at one block, then open **Team review**. Record the block, size, estimate, a personal thesis and a condition for changing it. Choose **Now** for an immediate review. A displayed block number and a response from one public endpoint are not independent consensus verification.

## Testnet permissions

Open **Vault proof** and refresh. The separate chain 97 reader checks transaction hashes, recipient vault, block numbers and receipt status against the [deployment](../apps/assistant/src/deployment.json). These transactions predate this revision. No new transaction is needed.

| Case | BscScan | Receipt |
| --- | --- | --- |
| Approved payee | [149366257](https://testnet.bscscan.com/tx/0x469109d997811278d2e458a26eb146547963ba4e5853d103c3b123aa17a1370d) | 0x1 |
| Unlisted payee | [149366261](https://testnet.bscscan.com/tx/0x1b6879345976cd74c5da7416c70283d565b0c8d21ebf2f92dd7e879dcbd169fb) | 0x0 |

The reason PayeeNotAllowed is from deployment metadata. The receipts alone establish success or failure. These tests do not protect a separate Aster order or establish the safety of a mainnet wallet.

## Reproduction

Use Node 24, npm and a Chromium binary. The CLI prints a new observation without modifying the saved one. The optional browser suite makes real, read-only public RPC calls, deliberately blocks one refresh and uses a fresh browser context for local state.

```sh
npm ci
node apps/assistant/check-bsc.mjs
npm run typecheck
npm test
npm run build
npm run dev
# In a second terminal
BASE=http://localhost:5173/ CHROME=/usr/bin/chromium npm run test:desk -w @banns/assistant
```

Only the reader's public contract data and transaction identifiers go to the two BNB RPCs. Input size is processed locally. Chat drafts are editable and require a send action. Decisions in the public demo are stored in the browser. Never enter private credentials or seed phrases.
