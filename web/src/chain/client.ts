/** Everything that talks to the blockchain without needing a wallet. */
import { BrowserProvider, Contract, Interface, JsonRpcProvider, type ContractRunner } from "ethers";
import reliefAbi from "./generated/ReliefChain.json";
import tokenAbi from "./generated/AidToken.json";
import deployments from "./generated/deployments.json";
import type { LedgerEvent, Snapshot } from "./model";

export const CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID ?? 31337);
export const IS_LOCAL = CHAIN_ID === 31337;
/** Public demo site: the blockchain runs inside the visitor's browser (see demoChain.ts). */
export const IS_DEMO = import.meta.env.VITE_DEMO === "1";

/** Known test networks. The VITE_ variables override these or add another network. */
const networks: Record<number, { name: string; rpc: string; explorer: string }> = {
  31337: { name: "Local test chain", rpc: "http://127.0.0.1:8545", explorer: "" },
  560048: { name: "Hoodi testnet", rpc: "https://ethereum-hoodi-rpc.publicnode.com", explorer: "https://hoodi.etherscan.io" },
};
const network = networks[CHAIN_ID];
export const RPC_URL: string = import.meta.env.VITE_RPC_URL || network?.rpc;
export const EXPLORER_URL: string = import.meta.env.VITE_EXPLORER_URL || (network?.explorer ?? "");
export const HAS_FAUCET = !!network; // the test token exists only on the networks above
export const CHAIN_NAME = IS_DEMO ? "Demo blockchain in this browser" : network?.name ?? `Chain ${CHAIN_ID}`;

const deployment = (deployments as Record<string, { address: string; token: string; startBlock: number }>)[CHAIN_ID];
if (!deployment) throw new Error(`ReliefChain is not deployed on chain ${CHAIN_ID}. Run the deploy script first.`);
export const RELIEF_ADDRESS = deployment.address;
export const TOKEN_ADDRESS = deployment.token;

export const provider = IS_DEMO
  ? new BrowserProvider({ request: async (call) => (await import("./demoChain")).request(call) }, CHAIN_ID, { cacheTimeout: -1 })
  : new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true, cacheTimeout: -1 });
export const reliefInterface = new Interface(reliefAbi);
export const reliefAt = (runner: ContractRunner) => new Contract(RELIEF_ADDRESS, reliefInterface, runner);
export const tokenAt = (runner: ContractRunner) => new Contract(TOKEN_ADDRESS, tokenAbi, runner);
export const relief = reliefAt(provider);
export const token = tokenAt(provider);

// ------------------------------------------------------------------ reading

const PAGE = 200;
const LOG_RANGE = 10_000;
/** Fields that hold money or a hash-like id and must stay bigint. Every other number is small. */
const MONEY = new Set(["goal", "maxPerBeneficiary", "raised", "reserved", "spent", "refunded", "amount", "redeemed"]);

function plain(result: any): any {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(result.toObject())) {
    out[key] = typeof value === "bigint" && !MONEY.has(key) ? Number(value) : value;
  }
  return out;
}

async function readAll(method: string, total: bigint): Promise<any[]> {
  const pages = Math.ceil(Number(total) / PAGE);
  const results = await Promise.all(
    Array.from({ length: pages }, (_, i) => relief.getFunction(method).staticCall(i * PAGE, PAGE)),
  );
  return results.flatMap((page) => [...page].map(plain));
}

let events: LedgerEvent[] = [];
let nextBlock = deployment.startBlock;
const blockTimes = new Map<number, number>();

async function blockTime(block: number) {
  if (!blockTimes.has(block)) blockTimes.set(block, (await provider.getBlock(block))!.timestamp);
  return blockTimes.get(block)!;
}

/** Reads only the logs added since the previous call. */
async function readEvents(head: number): Promise<LedgerEvent[]> {
  if (head < nextBlock - 1) {
    events = []; // the local chain was restarted
    nextBlock = deployment.startBlock;
    blockTimes.clear();
  }
  while (nextBlock <= head) {
    const to = Math.min(head, nextBlock + LOG_RANGE - 1);
    const logs = await provider.getLogs({ address: RELIEF_ADDRESS, fromBlock: nextBlock, toBlock: to });
    const parsed = await Promise.all(
      logs.map(async (log): Promise<LedgerEvent | null> => {
        const e = reliefInterface.parseLog(log);
        if (!e) return null;
        const args = plain(e.args);
        return {
          key: `${log.transactionHash}-${log.index}`,
          name: e.name,
          args,
          campaignId: args.campaignId ?? null,
          block: log.blockNumber,
          time: await blockTime(log.blockNumber),
          tx: log.transactionHash,
        };
      }),
    );
    const fresh = parsed.filter((e) => e !== null).reverse();
    events = [...fresh, ...events];
    nextBlock = to + 1;
  }
  return events;
}

let reading: Promise<Snapshot> | null = null;

/** Loads the full public state. Concurrent callers share one read. */
export function readSnapshot(): Promise<Snapshot> {
  return (reading ??= load().finally(() => (reading = null)));
}

async function load(): Promise<Snapshot> {
  const [head, counts, paused] = await Promise.all([provider.getBlockNumber(), relief.counts(), relief.paused()]);
  const [organisations, campaigns, beneficiaries, vouchers, ledger] = await Promise.all([
    readAll("getOrganisations", counts.orgs),
    readAll("getCampaigns", counts.campaigns),
    readAll("getBeneficiaries", counts.beneficiaries),
    readAll("getVouchers", counts.vouchers),
    readEvents(head),
  ]);
  return { organisations, campaigns, beneficiaries, vouchers, events: ledger, paused };
}

// ------------------------------------------------------------------- errors

const MESSAGES: Record<string, string> = {
  AlreadyRegistered: "This wallet is already registered in another role.",
  NotApproved: "Your organisation is not approved for this action.",
  NotCampaignOwner: "Only the NGO that runs this campaign can do that.",
  InvalidInput: "Some details are missing or out of range. Check the form and try again.",
  InvalidStatus: "That change is not possible from the current status.",
  CampaignNotActive: "This campaign is not active.",
  CampaignEnded: "This campaign's donation deadline has passed.",
  DuplicateIdentity: "This identity number is already registered with another wallet.",
  BeneficiaryInactive: "One of these wallets is not an active, registered beneficiary.",
  InsufficientFunds: "The campaign does not have enough available money for these vouchers.",
  BeneficiaryLimitExceeded: "This would exceed the campaign's limit per household.",
  CategoryNotAllowed: "This aid category is not allowed here.",
  VoucherNotActive: "This voucher has already been used or withdrawn.",
  VoucherExpired: "This voucher has expired.",
  VoucherNotExpired: "This voucher has not expired yet.",
  AmountExceedsVoucher: "The amount is more than the voucher has left.",
  CodeExpired: "This payment code has expired. Ask for a new one.",
  CodeAlreadyUsed: "This payment code has already been used.",
  InvalidSignature: "This payment code was made for a different shop or amount, or was not signed by the voucher holder.",
  NothingToRefund: "There is nothing to refund right now.",
  EnforcedPause: "The programme is paused by the administrator. Try again later.",
  AccessControlUnauthorizedAccount: "Only the administrator can do that.",
  ERC20InsufficientBalance: "Your wallet does not have enough aPKR.",
};

export function explainError(error: any): string {
  if (error?.code === "ACTION_REJECTED") return "You declined the request in your wallet.";
  if (error?.code === "INSUFFICIENT_FUNDS") return "This wallet has no ETH to pay the network fee.";
  let name: string | undefined = error?.revert?.name;
  if (!name) {
    const data = error?.data ?? error?.info?.error?.data?.data ?? error?.info?.error?.data;
    if (typeof data === "string") {
      try { name = reliefInterface.parseError(data)?.name; } catch { /* not one of our errors */ }
    }
  }
  if (name && MESSAGES[name]) return MESSAGES[name];
  if (error?.code === "NETWORK_ERROR" || /fetch|ECONNREFUSED/i.test(error?.message ?? "")) return "The blockchain cannot be reached.";
  return error?.shortMessage ?? error?.message ?? "Something went wrong.";
}
