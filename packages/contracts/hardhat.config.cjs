require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");

const { PRIVATE_KEY, BSC_TESTNET_RPC } = process.env;

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.28",
    settings: { optimizer: { enabled: true, runs: 500 }, viaIR: true, evmVersion: "cancun" },
  },
  networks: {
    // MINE_REVERTS=1 mines failing transactions instead of throwing, the way a public chain does (scripts/prove.cjs).
    hardhat: {
      initialDate: "2026-12-19T00:00:00Z",
      ...(process.env.MINE_REVERTS ? { throwOnTransactionFailures: false, throwOnCallFailures: false } : {}),
    },
    // BNB Smart Chain testnet (chainId 97). Fund the deployer from the official faucet.
    bscTestnet: {
      url: BSC_TESTNET_RPC || "https://bsc-testnet.bnbchain.org",
      chainId: 97,
      // A fixed price above the 0.1 gwei floor (the suggested price dips below it at times). BSC_GAS_PRICE_WEI overrides it.
      gasPrice: Number(process.env.BSC_GAS_PRICE_WEI || 1_000_000_000),
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
    },
    // opBNB testnet (chainId 5611): cheaper, faster blocks.
    opbnbTestnet: {
      url: "https://opbnb-testnet-rpc.bnbchain.org",
      chainId: 5611,
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
    },
  },
  paths: { tests: "./test" },
  mocha: { timeout: 60000 },
};
