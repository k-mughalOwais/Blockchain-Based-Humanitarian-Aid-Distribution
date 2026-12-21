/**
 * Deploys ReliefChain and writes its address and ABI into the web app.
 * On the local chain it also creates a month of demo activity.
 *
 * TOKEN_ADDRESS (optional): use an existing stablecoin instead of deploying the test token.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { artifacts, network } from "hardhat";
import { seed } from "./seed.js";

const connection = await network.create();
const { ethers } = connection;
const [admin] = await ethers.getSigners();
const chainId = Number((await ethers.provider.getNetwork()).chainId);
const isLocal = chainId === 31337;

console.log(`Deploying to chain ${chainId} as ${admin.address}`);
const tokenAddress =
  process.env.TOKEN_ADDRESS ||
  (await (await (await ethers.deployContract("AidToken")).waitForDeployment()).getAddress());
const relief = await ethers.deployContract("ReliefChain", [tokenAddress, admin.address]);
await relief.waitForDeployment();
const receipt = await relief.deploymentTransaction()!.wait();
const address = await relief.getAddress();
console.log(`  ReliefChain  ${address}\n  Token        ${tokenAddress}`);

if (isLocal) await seed(ethers, relief, await ethers.getContractAt("AidToken", tokenAddress));

const out = new URL("../../web/src/chain/generated/", import.meta.url);
mkdirSync(out, { recursive: true });
const file = new URL("deployments.json", out);
const deployments = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
deployments[chainId] = { address, token: tokenAddress, startBlock: receipt!.blockNumber };
const bytecode: Record<string, string> = {}; // lets the demo site run the contracts in the browser
for (const name of ["ReliefChain", "AidToken"]) {
  const { abi, bytecode: code } = await artifacts.readArtifact(name);
  bytecode[name] = code;
  writeFileSync(new URL(`${name}.json`, out), JSON.stringify(abi, null, 1) + "\n");
}
writeFileSync(new URL("bytecode.json", out), JSON.stringify(bytecode, null, 1) + "\n");
writeFileSync(file, JSON.stringify(deployments, null, 2) + "\n");
console.log("Web app configuration updated.");
await connection.close();
