import { test } from "node:test";
import assert from "node:assert/strict";
import { AgentKeys, assertTestnet, TESTNET_CHAIN_ID } from "../src/keys";

const seed = "0x" + "11".repeat(32);

test("each user gets a different, stable agent key", () => {
  const keys = new AgentKeys(seed, "bsc-testnet");
  const a = keys.address(1),
    b = keys.address(2);
  assert.notEqual(a, b);
  assert.equal(new AgentKeys(seed, "bsc-testnet").address(1), a);
  assert.notEqual(new AgentKeys("0x" + "22".repeat(32), "bsc-testnet").address(1), a);
});

test("the seed is bound to the testnet: raw BIP-32 on the same seed gives another key", async () => {
  const { HDKey, privateKeyToAccount } = await import("viem/accounts");
  const { hexToBytes, bytesToHex } = await import("viem");
  const raw = HDKey.fromMasterSeed(hexToBytes(seed as `0x${string}`)).derive("m/44'/60'/0'/0/1");
  assert.notEqual(
    privateKeyToAccount(bytesToHex(raw.privateKey!)).address,
    new AgentKeys(seed, "bsc-testnet").address(1),
  );
});

test("refuses any chain but BSC testnet, and any network label but bsc-testnet", () => {
  const keys = new AgentKeys(seed, "bsc-testnet");
  for (const chain of [56, 1, 8453, 0]) assert.throws(() => keys.key(1, chain), /chain 97/);
  assert.ok(keys.key(1, TESTNET_CHAIN_ID));
  for (const net of [undefined, "", "bsc", "mainnet", "BSC-TESTNET"])
    assert.throws(() => new AgentKeys(seed, net), /testnet-only/);
});

test("rejects bad seeds and indexes", () => {
  for (const bad of ["", "0x1234", "11".repeat(32), "0x" + "zz".repeat(32)])
    assert.throws(() => new AgentKeys(bad, "bsc-testnet"), /32 bytes/);
  const keys = new AgentKeys(seed, "bsc-testnet");
  for (const i of [0, -1, 1.5, 2 ** 31]) assert.throws(() => keys.key(i, 97), /index/);
});

test("assertTestnet accepts only chain 0x61", async () => {
  const rpc = (id: string) => (async () => new Response(JSON.stringify({ result: id }))) as unknown as typeof fetch;
  await assertTestnet("http://rpc", rpc("0x61"));
  await assert.rejects(assertTestnet("http://rpc", rpc("0x38")), /not BSC testnet/);
  await assert.rejects(assertTestnet("http://rpc", rpc("0x1")), /not BSC testnet/);
});
