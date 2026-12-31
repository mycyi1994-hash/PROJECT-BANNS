import { it, expect } from "vitest";
import { estimate, FACTORY, PAIR, readPool, readReceipts } from "../src/desk/bsc";
import snapshot from "../src/desk/snapshot.json";

const pad = (s: string) => s.padStart(64, "0");
const responses: Record<string, string> = {
  "0xe6a43905": pad(PAIR.slice(2)),
  "0x0dfe1681": pad("55d398326f99059ff775485246999027b3197955"),
  "0xd21220a7": pad("bb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c"),
  "0x0902f1ac": pad("10") + pad("20") + pad("30"),
};
const poolReader =
  (override: Record<string, string> = {}) =>
  async (method: string, ...params: unknown[]) => {
    if (method === "eth_chainId") return "0x38";
    if (method === "eth_getBlockByNumber") {
      expect(params).toEqual(["finalized", false]);
      return { number: "0x457", hash: "0x" + "13".repeat(32), timestamp: "0x6b35b898" };
    }
    expect(method).toBe("eth_call");
    const call = params[0] as { to: string; data: string };
    expect(params[1]).toBe("0x457");
    const key = call.data.slice(0, 10);
    expect(call.to).toBe(key === "0xe6a43905" ? FACTORY : PAIR);
    if (call.to === FACTORY) expect(call.data).toBe(key + responses["0x0dfe1681"] + responses["0xd21220a7"]);
    return "0x" + (override[key] ?? responses[key]);
  };
it("pins the factory, token ordering and reserves to a finalized BSC block", async () => {
  expect(await readPool(poolReader())).toMatchObject({ chain: 56, block: 1111, usdt: "16", bnb: "32" });
});
it("rejects an unexpected network before trusting any pool", async () => {
  await expect(readPool(async () => "0x61")).rejects.toThrow("Unexpected chain");
  await expect(readReceipts(async () => "0x38")).rejects.toThrow("Testnet required");
});
it("refuses other pairs, flipped decimals assumptions, malformed and empty reserves", async () => {
  for (const key of ["0xe6a43905", "0xd21220a7", "0x0dfe1681", "0x0902f1ac"]) {
    await expect(readPool(poolReader({ [key]: pad("123") }))).rejects.toThrow();
  }
  await expect(readPool(poolReader({ "0x0902f1ac": pad("1") + pad("0") + pad("1") }))).rejects.toThrow();
});
it("floors the constant-product output in base units, including the assumed fee", () => {
  const pool = { ...snapshot.pool, bnb: "1000000000000000000", usdt: "1000000000000000000" };
  expect(estimate(pool, "1")?.outputWei).toBe("499374217772215269");
  expect(estimate(pool, "10")!.impact).toBeGreaterThan(estimate(pool, "1")!.impact);
  expect(estimate(snapshot.pool, "1")!.out).toBeCloseTo(468.388459, 5);
  for (const bad of ["", "0.0", "-1", "1e4", "+1", "NaN", "0.000000001", "3,4", "10000000"])
    expect(estimate(pool, bad)).toBeUndefined();
});
const receiptReader =
  (override: Record<string, string> = {}) =>
  async (method: string, ...params: unknown[]) => {
    if (method === "eth_chainId") return "0x61";
    expect(method).toBe("eth_getTransactionReceipt");
    const row = snapshot.receipts.find((x) => x.hash === params[0])!;
    return {
      transactionHash: row.hash,
      to: row.vault,
      blockNumber: "0x" + row.block.toString(16),
      status: row.status,
      ...override,
    };
  };
it("checks both testnet receipts against the recorded deployment", async () => {
  expect(await readReceipts(receiptReader())).toEqual(snapshot.receipts);
  for (const key of ["transactionHash", "to", "status", "blockNumber"]) {
    await expect(readReceipts(receiptReader({ [key]: "0x0" }))).rejects.toThrow();
  }
});
