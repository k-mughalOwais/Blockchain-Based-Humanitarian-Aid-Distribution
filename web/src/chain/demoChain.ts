/**
 * A small blockchain that runs inside the browser, for the public demo site.
 *
 * It executes the real compiled contracts in a real EVM and answers the JSON-RPC calls ethers makes, so
 * the rest of the app cannot tell the difference. There is no network behind it: each visitor has a
 * private copy. The transaction list is kept in localStorage, and every tab replays it, so several tabs
 * can play different roles in the same demo.
 *
 * Consensus, gas fees and ETH balances are left out, because nothing in the app depends on them.
 */
import { Common, Hardfork, Mainnet, createCustomCommon } from "@ethereumjs/common";
import { createEVM, type EVM } from "@ethereumjs/evm";
import { SimpleStateManager } from "@ethereumjs/statemanager";
import { bytesToHex, createAccount, createAddressFromString, hexToBytes } from "@ethereumjs/util";
import * as ethersLibrary from "ethers";
import { BrowserProvider, Contract, ContractFactory, Transaction, id, toQuantity } from "ethers";
import { seed } from "../../../contracts/scripts/seed";
import { RELIEF_ADDRESS } from "./client";
import { demoAccounts, demoWallet } from "./demo";
import tokenAbi from "./generated/AidToken.json";
import reliefAbi from "./generated/ReliefChain.json";
import bytecode from "./generated/bytecode.json";

const CHAIN_ID = 31337;
const GAS = 30_000_000n;
const STORAGE_KEY = "reliefchain.demo";
/** Campaigns and vouchers have real expiry dates, so an old demo is replaced by a fresh one. */
const MAX_AGE = 10 * 86_400;
/** Changes whenever the contracts do, which discards demos made with older ones. */
const VERSION = id(bytecode.AidToken + bytecode.ReliefChain).slice(0, 18);

interface Entry { hash: string; from: string; to: string | null; data: string; time: number }
interface Saved { version: string; start: number; txs: Entry[] }
interface Block { number: number; time: number; hash: string; parent: string }
type Hex = `0x${string}`;

const now = () => Math.floor(Date.now() / 1000);
const blockHash = (n: number) => id(`reliefchain-demo-block-${n}`);

let evm: EVM;
let start = 0;
let txs: Entry[] = [];
let blocks: Block[] = [];
let logs: any[] = [];
let receipts = new Map<string, any>();
let clock = 0; // time of the latest block, or later if the seed script moved it
let seeding = false;

// ---------------------------------------------------------------- execution

async function begin(at: number) {
  const common: Common = createCustomCommon({ chainId: CHAIN_ID }, Mainnet, { hardfork: Hardfork.Cancun });
  evm = await createEVM({ common, stateManager: new SimpleStateManager({ common }) });
  start = at;
  clock = at;
  txs = [];
  logs = [];
  receipts = new Map();
  blocks = [{ number: 0, time: at, hash: blockHash(0), parent: "0x" + "0".repeat(64) }];
}

function run(from: string, to: string | null, data: string, number: number, time: number) {
  const header = {
    number: BigInt(number), timestamp: BigInt(time), coinbase: createAddressFromString("0x" + "0".repeat(40)),
    difficulty: 0n, prevRandao: new Uint8Array(32), gasLimit: GAS, baseFeePerGas: 0n, getBlobGasPrice: () => 1n,
  };
  const caller = createAddressFromString(from);
  return evm.runCall({
    caller, origin: caller, to: to ? createAddressFromString(to) : undefined, data: hexToBytes(data as Hex),
    gasLimit: GAS, skipBalance: true, skipNonceIncrement: true, block: { header } as any,
  });
}

function revertError(data: string) {
  return Object.assign(new Error("execution reverted"), { code: 3, data });
}

async function simulate(tx: any) {
  await evm.stateManager.checkpoint();
  try {
    const time = Math.max(clock, seeding ? 0 : now());
    const from = tx.from ?? "0x" + "0".repeat(40);
    if (!tx.to) await bumpNonce(from);
    const { execResult } = await run(from, tx.to ?? null, tx.data ?? tx.input ?? "0x", blocks.length, time);
    await evm.journal.cleanup();
    const output = bytesToHex(execResult.returnValue);
    if (execResult.exceptionError) throw revertError(output);
    return { output, gas: execResult.executionGasUsed };
  } finally {
    await evm.stateManager.revert();
  }
}

async function nonceOf(address: string) {
  return (await evm.stateManager.getAccount(createAddressFromString(address)))?.nonce ?? 0n;
}
async function bumpNonce(address: string) {
  await evm.stateManager.putAccount(createAddressFromString(address), createAccount({ nonce: (await nonceOf(address)) + 1n }));
}

/** Runs one transaction in its own block. */
async function apply(tx: Entry) {
  const number = blocks.length;
  await bumpNonce(tx.from);
  const { execResult, createdAddress } = await run(tx.from, tx.to, tx.data, number, tx.time);
  await evm.journal.cleanup();
  const block = { number, time: tx.time, hash: blockHash(number), parent: blockHash(number - 1) };
  const position = { blockHash: block.hash, blockNumber: toQuantity(number), transactionHash: tx.hash, transactionIndex: "0x0" };
  const failed = !!execResult.exceptionError;
  const own = failed ? [] : (execResult.logs ?? []).map(([address, topics, data], i) => ({
    ...position, address: bytesToHex(address), topics: topics.map((t) => bytesToHex(t)), data: bytesToHex(data),
    logIndex: toQuantity(i), removed: false, block: number,
  }));
  blocks.push(block);
  logs.push(...own);
  clock = Math.max(clock, tx.time);
  txs.push(tx);
  receipts.set(tx.hash, {
    ...position, from: tx.from, to: tx.to, contractAddress: createdAddress?.toString() ?? null, logs: own,
    logsBloom: "0x" + "0".repeat(512), status: failed ? "0x0" : "0x1", type: "0x2",
    gasUsed: toQuantity(execResult.executionGasUsed), cumulativeGasUsed: toQuantity(execResult.executionGasUsed), effectiveGasPrice: "0x1",
  });
}

// ----------------------------------------------------------------- JSON-RPC

async function handle(method: string, params: any[] = []): Promise<any> {
  switch (method) {
    case "eth_chainId": return toQuantity(CHAIN_ID);
    case "net_version": return String(CHAIN_ID);
    case "eth_blockNumber": return toQuantity(blocks.length - 1);
    case "eth_accounts": return [];
    case "eth_gasPrice": case "eth_maxPriorityFeePerGas": return "0x1";
    case "eth_getBalance": return "0x0";
    case "eth_getTransactionCount": return toQuantity(await nonceOf(params[0]));
    case "eth_getCode": return bytesToHex(await evm.stateManager.getCode(createAddressFromString(params[0])));
    case "eth_call": return (await simulate(params[0])).output;
    case "eth_estimateGas": return toQuantity((await simulate(params[0])).gas + 100_000n);
    case "eth_getTransactionReceipt": return receipts.get(params[0]) ?? null;
    case "eth_getBlockByNumber": {
      const latest = !String(params[0]).startsWith("0x");
      const block = latest ? blocks[blocks.length - 1] : blocks[Number(params[0])];
      if (!block) return null;
      return {
        number: toQuantity(block.number), hash: block.hash, parentHash: block.parent,
        timestamp: toQuantity(latest && seeding ? clock : block.time), nonce: "0x0000000000000000", difficulty: "0x0",
        gasLimit: toQuantity(GAS), gasUsed: "0x0", miner: "0x" + "0".repeat(40), extraData: "0x", baseFeePerGas: "0x1", transactions: [],
      };
    }
    case "eth_getLogs": {
      const { address, fromBlock, toBlock } = params[0];
      const from = Number(fromBlock ?? 0);
      const to = String(toBlock).startsWith("0x") ? Number(toBlock) : blocks.length;
      return logs.filter((l) => l.block >= from && l.block <= to && (!address || l.address.toLowerCase() === address.toLowerCase()));
    }
    case "eth_sendRawTransaction": {
      const tx = Transaction.from(params[0]);
      const from = tx.from!;
      if (BigInt(tx.nonce) !== (await nonceOf(from))) throw new Error("This transaction is out of date. Try again.");
      if (!seeding) await simulate({ from, to: tx.to, data: tx.data }); // refuse transactions that would fail
      const time = seeding ? clock + 1 : Math.max(clock, now());
      await apply({ hash: tx.hash!, from, to: tx.to, data: tx.data, time });
      return tx.hash;
    }
    // Used only by the seed script.
    case "evm_setNextBlockTimestamp": clock = Number(params[0]) - 1; return null;
    case "evm_mine": clock += 1; return null;
    default: throw Object.assign(new Error(`The demo blockchain does not support ${method}`), { code: -32601 });
  }
}

// ------------------------------------------------------- storage and tabs

let lastText: string | null = null;
let memoryOnly = false;

function save() {
  if (memoryOnly) return;
  lastText = JSON.stringify({ version: VERSION, start, txs } satisfies Saved);
  try {
    localStorage.setItem(STORAGE_KEY, lastText);
  } catch {
    memoryOnly = true; // storage is blocked or full: the demo still works in this tab
  }
}

function read(): Saved | null {
  const text = localStorage.getItem(STORAGE_KEY);
  lastText = text;
  try {
    const saved = JSON.parse(text ?? "null") as Saved | null;
    return saved?.version === VERSION && now() - saved.start < MAX_AGE ? saved : null;
  } catch {
    return null;
  }
}

/** Applies transactions other tabs have made. */
async function sync() {
  if (memoryOnly || localStorage.getItem(STORAGE_KEY) === lastText) return;
  const saved = read();
  if (!saved || saved.start !== start || saved.txs.length < txs.length) {
    location.reload(); // another tab reset the demo
    return new Promise<void>(() => {});
  }
  for (const tx of saved.txs.slice(txs.length)) await apply(tx);
}

async function createDemo() {
  const present = now();
  await begin(present - 31 * 86_400);
  seeding = true;
  const provider = new BrowserProvider({ request: ({ method, params }) => handle(method, params as any[]) }, CHAIN_ID, { cacheTimeout: -1 });
  const signers = demoAccounts().map((a) => demoWallet(a.index).connect(provider));
  // Same order as contracts/scripts/deploy.ts, so the contracts get the same addresses.
  const token = await new ContractFactory(tokenAbi, bytecode.AidToken, signers[0]).deploy();
  const relief = await new ContractFactory(reliefAbi, bytecode.ReliefChain, signers[0]).deploy(await token.getAddress(), signers[0].address);
  const hardhatLike = { ...ethersLibrary, provider, getSigners: async () => signers };
  await seed(hardhatLike, new Contract(await relief.getAddress(), reliefAbi, signers[0]), new Contract(await token.getAddress(), tokenAbi, signers[0]));
  if ((await relief.getAddress()) !== RELIEF_ADDRESS || (await provider.getCode(RELIEF_ADDRESS)) === "0x") {
    throw new Error("The demo contracts were not created at the expected addresses.");
  }
  provider.destroy();
  seeding = false;
  start = present;
  save();
}

/** One tab at a time may write, so two tabs never add different transactions at the same position. */
const exclusively = <T>(work: () => Promise<T>): Promise<T> =>
  navigator.locks ? navigator.locks.request(STORAGE_KEY, work) as Promise<T> : work();

const ready = exclusively(async () => {
  const saved = (() => { try { return read(); } catch { memoryOnly = true; return null; } })();
  if (!saved) return createDemo();
  await begin(saved.start - 31 * 86_400);
  for (const tx of saved.txs) await apply(tx);
  start = saved.start;
});

let queue: Promise<unknown> = ready;

/** EIP-1193 entry point. Requests run one after another, because they share one EVM. */
export function request({ method, params }: { method: string; params?: any }): Promise<any> {
  const work = async () => {
    await ready;
    if (method !== "eth_sendRawTransaction") { await sync(); return handle(method, params); }
    return exclusively(async () => {
      await sync();
      const hash = await handle(method, params);
      save();
      return hash;
    });
  };
  const result = queue.then(work, work);
  queue = result.catch(() => {});
  return result;
}

export function reset() {
  localStorage.removeItem(STORAGE_KEY);
  location.reload();
}
