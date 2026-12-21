import "dotenv/config";
import { defineConfig } from "hardhat/config";
import toolbox from "@nomicfoundation/hardhat-toolbox-mocha-ethers";

const { DEPLOYER_PRIVATE_KEY } = process.env;
const HOODI_RPC_URL = process.env.HOODI_RPC_URL || "https://ethereum-hoodi-rpc.publicnode.com";

export default defineConfig({
  plugins: [toolbox],
  solidity: {
    version: "0.8.28",
    settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun" },
  },
  networks: {
    // `hardhat node` starts 31 days in the past so the demo data can build a month of history.
    // The seed script then brings the clock back to the present.
    node: { type: "edr-simulated", chainId: 31337, initialDate: new Date(Date.now() - 31 * 86_400_000) },
    localhost: { type: "http", chainType: "l1", url: "http://127.0.0.1:8545" },
    ...(DEPLOYER_PRIVATE_KEY
      ? { hoodi: { type: "http" as const, chainType: "l1" as const, url: HOODI_RPC_URL, accounts: [DEPLOYER_PRIVATE_KEY] } }
      : {}),
  },
});
