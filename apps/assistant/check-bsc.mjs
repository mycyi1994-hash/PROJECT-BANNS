// Node 24, public RPCs only. Print results so the operator can review before refreshing the saved snapshot.
import { readPool, readReceipts } from "./src/desk/bsc.ts";
const [pool, receipts] = await Promise.all([readPool(), readReceipts()]);
console.log(JSON.stringify({ observed: new Date().toISOString(), pool, receipts }, null, 2));
