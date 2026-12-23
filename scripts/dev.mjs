// Starts the local blockchain, deploys the contracts with demo data, then starts the web app.
// Tools are started directly rather than through npm, so startup is quicker and nothing is left
// running when this process ends.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const path = (relative) => fileURLToPath(new URL(relative, root));
const HARDHAT = path("node_modules/hardhat/dist/src/cli.js");
const VITE = path("node_modules/vite/bin/vite.js");
const RPC = "http://127.0.0.1:8545";
const START_LIMIT = 4 * 60_000;

// Hardhat and Vite need a recent Node.js. Say so plainly instead of failing with a cryptic error.
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`ReliefChain needs Node.js 22.13 or newer, but this is ${process.version}.`);
  console.error("Install the current LTS from https://nodejs.org (on Windows: winget install OpenJS.NodeJS.LTS), then open a new terminal.");
  process.exit(1);
}

const children = new Set();
const run = (script, args, cwd, stdio = "inherit") => {
  const child = spawn(process.execPath, [script, ...args], { cwd: path(cwd), stdio });
  children.add(child);
  child.on("exit", () => children.delete(child));
  return child;
};
const finished = (child) => new Promise((ok) => child.on("exit", ok));
const rpcUp = () =>
  fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}',
    signal: AbortSignal.timeout(3000),
  }).then((r) => r.ok, () => false);

const stop = (code) => process.exit(code);
process.on("exit", () => children.forEach((c) => c.kill()));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

if (await rpcUp()) {
  console.error("Port 8545 is already in use. Stop the other blockchain node, then run this again.");
  stop(1);
}

console.log("Starting the local blockchain...");
run(HARDHAT, ["node"], "contracts", ["ignore", "ignore", "inherit"]).on("exit", (code) => {
  console.error("The blockchain node stopped.");
  stop(code || 1);
});

const started = Date.now();
let reminded = false;
while (!(await rpcUp())) {
  const waited = Date.now() - started;
  if (waited > START_LIMIT) {
    console.error("The blockchain node did not start in time. Close some other programs and try again.");
    stop(1);
  }
  if (waited > 20_000 && !reminded) {
    console.log("Still starting. This takes longer when the computer is low on memory.");
    reminded = true;
  }
  await new Promise((r) => setTimeout(r, 400));
}

const deployed = await finished(run(HARDHAT, ["run", "scripts/deploy.ts", "--network", "localhost"], "contracts"));
if (deployed !== 0) stop(1);
console.log("\nReliefChain is ready. Open http://localhost:5173 and choose Sign in to pick a demo account.\n");
run(VITE, [], "web").on("exit", (code) => stop(code || 0));
