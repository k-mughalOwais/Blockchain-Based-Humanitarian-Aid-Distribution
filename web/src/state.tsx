import { BrowserProvider, Wallet, type Contract, type Signer } from "ethers";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CHAIN_ID, CHAIN_NAME, EXPLORER_URL, IS_LOCAL, RPC_URL, explainError, provider, readSnapshot, relief, reliefAt, token, tokenAt } from "./chain/client";
import { demoAccounts, demoWallet } from "./chain/demo";
import { OrgKind, OrgStatus, same, type Beneficiary, type Organisation, type Snapshot } from "./chain/model";

export type Role = "admin" | "ngo" | "vendor" | "beneficiary" | "applicant" | "donor";
export interface Account { address: string; signer: Signer; via: "demo" | "browser" | "card" }
export interface Toast { id: number; tone: "busy" | "good" | "bad"; text: string }
type Contracts = { relief: Contract; token: Contract };

interface AppState {
  data: Snapshot | null;
  offline: boolean;
  account: Account | null;
  role: Role | null;
  org: Organisation | null;
  person: Beneficiary | null;
  balance: bigint;
  busy: boolean;
  toasts: Toast[];
  connectOpen: boolean;
  setConnectOpen(open: boolean): void;
  connectDemo(index: number): void;
  connectBrowser(): Promise<void>;
  connectCard(key: string): void;
  disconnect(): void;
  notify(tone: Toast["tone"], text: string): void;
  dismiss(id: number): void;
  /** Runs a transaction, reports progress, refreshes data. Resolves to true on success. */
  act(label: string, run: (c: Contracts) => Promise<any>): Promise<boolean>;
  nameOf(address: string): string;
  setLabel(address: string, label: string): void;
}

const Context = createContext<AppState>(null!);
export const useApp = () => useContext(Context);

const SESSION = "reliefchain.session";
const LABELS = "reliefchain.labels";
const readLabels = (): Record<string, string> => {
  try { return JSON.parse(localStorage.getItem(LABELS) ?? "{}"); } catch { return {}; }
};
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const demoAccount = (index: number): Account => {
  const wallet = demoWallet(index);
  return { address: wallet.address, signer: wallet.connect(provider), via: "demo" };
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [offline, setOffline] = useState(false);
  const [account, setAccount] = useState<Account | null>(() => {
    const saved = sessionStorage.getItem(SESSION) ?? "";
    return IS_LOCAL && saved.startsWith("demo:") ? demoAccount(Number(saved.slice(5))) : null;
  });
  const [isAdmin, setIsAdmin] = useState<{ address: string; value: boolean } | null>(null);
  const [balance, setBalance] = useState(0n);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [connectOpen, setConnectOpen] = useState(false);
  const [labels, setLabels] = useState(readLabels);
  const nextToast = useRef(1);

  const refresh = useCallback(async () => {
    try {
      setData(await readSnapshot());
      setOffline(false);
    } catch (e) {
      console.error(e);
      setOffline(true);
    }
  }, []);

  // Refresh whenever a new block arrives, so every open window stays current.
  useEffect(() => {
    let seen = -1;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const head = await provider.getBlockNumber();
        if (head !== seen) { await refresh(); seen = head; }
      } catch { setOffline(true); seen = -1; }
      if (!stopped) timer = setTimeout(tick, IS_LOCAL ? 2000 : 8000);
    };
    void tick();
    return () => { stopped = true; clearTimeout(timer); };
  }, [refresh]);

  const address = account?.address;
  useEffect(() => {
    if (!address) { setBalance(0n); setIsAdmin(null); return; }
    let current = true;
    token.balanceOf(address).then((b: bigint) => current && setBalance(b), () => {});
    relief.hasRole("0x" + "0".repeat(64), address).then((value: boolean) => current && setIsAdmin({ address, value }), () => {});
    return () => { current = false; };
  }, [address, data]);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const show = useCallback((tone: Toast["tone"], text: string) => {
    const id = nextToast.current++;
    setToasts((t) => [...t.slice(-2), { id, tone, text }]);
    if (tone !== "busy") setTimeout(() => dismiss(id), tone === "bad" ? 8000 : 4500);
    return id;
  }, []);
  const notify = useCallback((tone: Toast["tone"], text: string) => { show(tone, text); }, [show]);

  const act = useCallback(async (label: string, run: (c: Contracts) => Promise<any>) => {
    if (!account) { setConnectOpen(true); return false; }
    setBusy(true);
    const pending = show("busy", `${label}: waiting for confirmation`);
    try {
      const tx = await run({ relief: reliefAt(account.signer), token: tokenAt(account.signer) });
      await tx?.wait?.();
      await refresh();
      show("good", `${label}: done`);
      return true;
    } catch (e) {
      console.error(e);
      show("bad", explainError(e));
      return false;
    } finally {
      dismiss(pending);
      setBusy(false);
    }
  }, [account, refresh, show]);

  const connectBrowser = useCallback(async () => {
    const ethereum = (window as any).ethereum;
    if (!ethereum) { show("bad", "No browser wallet found. Install MetaMask, then reload this page."); return; }
    const hexId = "0x" + CHAIN_ID.toString(16);
    try {
      await ethereum.request({ method: "eth_requestAccounts" });
      try {
        await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
      } catch (e: any) {
        if (e?.code !== 4902 && e?.data?.originalError?.code !== 4902) throw e;
        await ethereum.request({
          method: "wallet_addEthereumChain",
          params: [{ chainId: hexId, chainName: CHAIN_NAME, rpcUrls: [RPC_URL], nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, ...(EXPLORER_URL && { blockExplorerUrls: [EXPLORER_URL] }) }],
        });
      }
      const signer = await new BrowserProvider(ethereum).getSigner();
      setAccount({ address: await signer.getAddress(), signer, via: "browser" });
      localStorage.setItem(SESSION, "browser");
      sessionStorage.removeItem(SESSION);
      setConnectOpen(false);
    } catch (e: any) {
      show("bad", e?.code === 4001 ? "You declined the request in your wallet." : explainError(e));
    }
  }, [show]);

  // Reconnect a browser wallet that already granted access, and follow account and network changes.
  useEffect(() => {
    const ethereum = (window as any).ethereum;
    if (!ethereum?.on) return;
    if (localStorage.getItem(SESSION) === "browser") {
      ethereum.request({ method: "eth_accounts" }).then((a: string[]) => a.length && connectBrowser(), () => {});
    }
    const reload = () => { if (localStorage.getItem(SESSION) === "browser") location.reload(); };
    ethereum.on("accountsChanged", reload);
    ethereum.on("chainChanged", reload);
    return () => {
      ethereum.removeListener?.("accountsChanged", reload);
      ethereum.removeListener?.("chainChanged", reload);
    };
  }, [connectBrowser]);

  const org = useMemo(() => data?.organisations.find((o) => same(o.account, address)) ?? null, [data, address]);
  const person = useMemo(() => data?.beneficiaries.find((b) => same(b.account, address)) ?? null, [data, address]);

  // Null until we know, so the workspace never flashes the wrong role.
  let role: Role | null = null;
  if (address && data && isAdmin && isAdmin.address === address) {
    if (isAdmin.value) role = "admin";
    else if (org) role = org.status !== OrgStatus.Approved ? "applicant" : org.kind === OrgKind.NGO ? "ngo" : "vendor";
    else role = person ? "beneficiary" : "donor";
  }

  const nameOf = useCallback((a: string) => {
    const found = data?.organisations.find((o) => same(o.account, a));
    if (found) return found.name;
    if (labels[a.toLowerCase()]) return labels[a.toLowerCase()];
    if (IS_LOCAL) {
      const demo = demoAccounts().find((d) => same(d.address, a));
      // Households stay anonymous to the public, as they would be on a real deployment.
      const mayKnow = same(a, address) || demoAccounts().some((d) => same(d.address, address) && (d.role === "NGO" || d.role === "Administrator"));
      if (demo && (demo.role !== "Beneficiary" || mayKnow)) return demo.name;
    }
    return short(a);
  }, [data, labels, address]);

  const value: AppState = {
    data, offline, account, role, org, person, balance, busy, toasts, connectOpen, setConnectOpen, connectBrowser, notify, dismiss, act, nameOf,
    connectDemo(index) {
      setAccount(demoAccount(index));
      sessionStorage.setItem(SESSION, `demo:${index}`); // per tab, so each tab can be someone else
      localStorage.removeItem(SESSION);
      setConnectOpen(false);
    },
    connectCard(key) {
      try {
        const wallet = new Wallet(key.trim(), provider);
        setAccount({ address: wallet.address, signer: wallet, via: "card" }); // the key stays in memory only
        localStorage.removeItem(SESSION);
        sessionStorage.removeItem(SESSION);
        setConnectOpen(false);
      } catch { show("bad", "That is not a valid aid card key."); }
    },
    disconnect() { setAccount(null); localStorage.removeItem(SESSION); sessionStorage.removeItem(SESSION); },
    setLabel(a, label) {
      const next = { ...labels, [a.toLowerCase()]: label };
      setLabels(next);
      localStorage.setItem(LABELS, JSON.stringify(next));
    },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
