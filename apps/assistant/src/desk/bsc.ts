// The only data sent off-device are constant public contract addresses, calls and transaction IDs.
// Keep this reader independent of the wallet, account and order clients.
import deployment from "../deployment.json" with { type: "json" };

export const FACTORY = "0xca143ce32fe78f1f7019d7d551a6402fc5350c73";
export const PAIR = "0x16b9a82891338f9ba80e2d6970fdda79d1eb0dae";
const USDT = "55d398326f99059ff775485246999027b3197955";
const WBNB = "bb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c";
const word = (hex: string) => hex.padStart(64, "0");
type Reader = (method: string, ...args: unknown[]) => Promise<unknown>;

function rpc(endpoint: string): Reader {
  let id = 0;
  return async (method, ...params) => {
    const expected = ++id;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(9000),
      body: JSON.stringify({ jsonrpc: "2.0", id: expected, method, params }),
    });
    if (!response.ok) throw Error("HTTP");
    const data = await response.json();
    if (data.id !== expected || data.jsonrpc !== "2.0" || data.error || data.result == null) throw Error("RPC");
    return data.result;
  };
}
function hex(value: unknown, length?: number) {
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/i.test(value) || (length && value.length !== 2 + length))
    throw Error("Unexpected value");
  return value.toLowerCase();
}
function quantity(input: unknown) {
  const number = Number(hex(input));
  if (!Number.isSafeInteger(number) || number < 1) throw Error("Quantity");
  return number;
}
type Block = { number: string; hash: string; timestamp: string };
export async function readPool(read: Reader = rpc("https://bsc-dataseed.bnbchain.org/")) {
  const [chain, raw] = await Promise.all([
    read("eth_chainId"),
    read("eth_getBlockByNumber", "finalized", false),
  ]);
  if (quantity(chain) !== 56) throw Error("Unexpected chain");
  const b = raw as Block;
  const block = quantity(b.number),
    at = quantity(b.timestamp) * 1000,
    hash = hex(b.hash, 64);
  if (!Number.isFinite(new Date(at).getTime())) throw Error("Timestamp");
  const call = (data: string, to = PAIR) => read("eth_call", { to, data }, b.number);
  const [pair, token0, token1, reserves] = await Promise.all([
    call("0xe6a43905" + word(USDT) + word(WBNB), FACTORY),
    call("0x0dfe1681"),
    call("0xd21220a7"),
    call("0x0902f1ac"),
  ]);
  if (
    hex(pair, 64) !== "0x" + word(PAIR.slice(2)) ||
    hex(token0, 64) !== "0x" + word(USDT) ||
    hex(token1, 64) !== "0x" + word(WBNB)
  )
    throw Error("Pool mismatch");
  const bytes = hex(reserves, 192);
  const reserve = (offset: number) => {
    const value = BigInt("0x" + bytes.slice(offset, offset + 64));
    if (value <= 0n || value >= 2n ** 112n) throw Error("Invalid reserves");
    return value.toString();
  };
  return { chain: 56, block, hash, at, pair: PAIR, usdt: reserve(2), bnb: reserve(66) };
}
export type Pool = Awaited<ReturnType<typeof readPool>>;

export async function readReceipts(read: Reader = rpc("https://bsc-testnet-dataseed.bnbchain.org/")) {
  if (quantity(await read("eth_chainId")) !== 97 || deployment.chainId !== 97) throw Error("Testnet required");
  return Promise.all(
    (["pay", "poison"] as const).map(async (step, index) => {
      const hash = deployment.steps[step].hash;
      const r = (await read("eth_getTransactionReceipt", hash)) as Record<string, unknown>;
      const status = index === 0 ? "0x1" : "0x0";
      if (
        hex(r.transactionHash, 64) !== hash ||
        hex(r.to, 40) !== deployment.vault.toLowerCase() ||
        r.status !== status
      )
        throw Error("Receipt mismatch");
      return { step, hash, block: quantity(r.blockNumber), status, chain: 97, vault: deployment.vault };
    }),
  );
}

// Both tokens have 18 decimals. The user specifies WBNB already held (gas/wrapping excluded).
// Preserve integer flooring until converting to display units.
export function estimate(pool: Pool, size: string) {
  if (!/^(0|[1-9]\d{0,6})(\.\d{1,8})?$/.test(size)) return;
  const [units, frac = ""] = size.split(".");
  const amount = BigInt(units + frac.padEnd(18, "0"));
  if (!amount) return;
  const x = BigInt(pool.bnb),
    y = BigInt(pool.usdt);
  const net = amount * 9975n;
  const out = (net * y) / (10000n * x + net);
  if (!out) return;
  return {
    out: Number(out) / 1e18,
    spot: Number(y) / Number(x),
    impact: (100 * Number(net)) / Number(10000n * x + net),
    outputWei: out.toString(),
  };
}
