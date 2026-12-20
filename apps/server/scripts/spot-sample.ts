/** Print a timestamped sample to stdout. Only public requests, no user or exchange account. */
import { fetchEvidence } from "@banns/agent/market";

const results = [];
for (const symbol of ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT"]) {
  try { results.push((await fetchEvidence(symbol, "1h")).facts); }
  catch { console.error("Could not verify " + symbol); process.exitCode = 1; }
}
console.log(JSON.stringify({
  source: "Binance public spot API /api/v3/klines, 22 hourly candles, last close vs prior 20",
  retrievedAt: new Date().toISOString(), results,
}, null, 2));
