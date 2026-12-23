import "@fontsource-variable/archivo/wdth.css";
import "./styles.css";
import { CircleAlert, CircleCheck, Copy, LoaderCircle, LogOut, Menu, Wallet as WalletIcon } from "lucide-react";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { CHAIN_NAME, HAS_FAUCET, IS_DEMO, IS_LOCAL } from "./chain/client";
import { demoAccounts, type DemoRole } from "./chain/demo";
import { CampaignPage } from "./pages/Campaign";
import { Campaigns } from "./pages/Campaigns";
import { Home } from "./pages/Home";
import { Join } from "./pages/Join";
import { LedgerPage } from "./pages/Ledger";
import { Workspace } from "./pages/Workspace";
import { AppProvider, useApp, type Role } from "./state";
import { Empty, Modal, pkr } from "./ui";

const ROLE_NAMES: Record<Role, string> = {
  admin: "Administrator", ngo: "NGO", vendor: "Vendor", beneficiary: "Beneficiary", applicant: "Applicant", donor: "Donor",
};

/** Browser tab titles, so several open tabs (one per role) are easy to tell apart. */
const PAGE_TITLES: [RegExp, string][] = [
  [/^\/campaigns\/\d+/, "Campaign"], [/^\/campaigns/, "Campaigns"], [/^\/ledger/, "Public ledger"],
  [/^\/join/, "Join"], [/^\/workspace/, "My workspace"],
];

function Header() {
  const { account, role, balance, nameOf, setConnectOpen, disconnect, act, notify } = useApp();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);
  const who = account ? nameOf(account.address) : "";
  useEffect(() => {
    const page = PAGE_TITLES.find(([pattern]) => pattern.test(pathname))?.[1];
    document.title = [page, who, "ReliefChain"].filter(Boolean).join(" · ");
  }, [pathname, who]);
  return (
    <header className="site-header">
      <div className="wrap">
        <Link to="/" className="logo"><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={30} height={30} />ReliefChain</Link>
        <button className="icon-btn menu-btn" aria-expanded={open} aria-label="Menu" onClick={() => setOpen(!open)}><Menu size={22} /></button>
        <nav className={open ? "open" : ""} aria-label="Main">
          <NavLink to="/campaigns">Campaigns</NavLink>
          <NavLink to="/ledger">Public ledger</NavLink>
          <NavLink to="/join">Join as NGO or shop</NavLink>
          {account && <NavLink to="/workspace">My workspace</NavLink>}
        </nav>
        {account ? (
          <details className="account" key={account.address}>
            <summary><span className="who"><b>{nameOf(account.address)}</b><small>{role ? ROLE_NAMES[role] : "Loading"} · {pkr(balance)}</small></span></summary>
            <div className="menu">
              <code>{account.address}</code>
              <button onClick={() => navigator.clipboard.writeText(account.address).then(() => notify("good", "Wallet address copied"), () => notify("bad", "Could not copy the address."))}><Copy size={17} />Copy wallet address</button>
              {HAS_FAUCET && account.via !== "card" && (
                <button onClick={() => act("Adding test rupees", (c) => c.token.faucet(100_000_000_000n))}><WalletIcon size={17} />Get PKR 100,000 test money</button>
              )}
              <button onClick={() => setConnectOpen(true)}><WalletIcon size={17} />Switch account</button>
              <button onClick={disconnect}><LogOut size={17} />Sign out</button>
            </div>
          </details>
        ) : <button className="btn primary connect" onClick={() => setConnectOpen(true)}>Sign in</button>}
      </div>
    </header>
  );
}

function ConnectDialog() {
  const { setConnectOpen, connectBrowser, connectCard, connectDemo } = useApp();
  const roles: DemoRole[] = ["Administrator", "NGO", "Vendor", "Beneficiary", "Donor", "New applicant"];
  return (
    <Modal title="Sign in" onClose={() => setConnectOpen(false)}>
      {IS_LOCAL && (
        <section>
          <h3>Try a demo account</h3>
          <p className="muted small">Fictional people and test money. Open the site in several tabs to be a different person in each.</p>
          <div className="demo-list">
            {roles.map((role) => (
              <div key={role}><span>{role}</span>
                <div>{demoAccounts().filter((d) => d.role === role).map((d) => <button key={d.index} onClick={() => connectDemo(d.index)}>{d.name}</button>)}</div>
              </div>
            ))}
          </div>
        </section>
      )}
      {!IS_DEMO && <section>
        <h3>Use your own wallet</h3>
        <button className="btn" onClick={connectBrowser}><WalletIcon size={18} />Connect MetaMask or another browser wallet</button>
      </section>}
      <section>
        <h3>Use an aid card</h3>
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); connectCard(String(new FormData(e.currentTarget).get("key"))); }}>
          <input name="key" type="password" aria-label="Aid card key" placeholder="Aid card key" autoComplete="off" required />
          <button className="btn">Open</button>
        </form>
        <p className="muted small">For people who receive aid and were given a printed key. It is forgotten when you close this page.</p>
      </section>
    </Modal>
  );
}

function Toasts() {
  const { toasts, dismiss } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  // Re-open the popover on each change so messages sit above any open dialog.
  useEffect(() => { ref.current!.hidePopover(); if (toasts.length) ref.current!.showPopover(); }, [toasts]);
  const icons = { busy: LoaderCircle, good: CircleCheck, bad: CircleAlert };
  return (
    <div ref={ref} popover="manual" className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => { const Icon = icons[t.tone]; return <div key={t.id} className={`toast ${t.tone}`} onClick={() => t.tone !== "busy" && dismiss(t.id)} title={t.tone === "busy" ? undefined : "Click to dismiss"}><Icon size={20} aria-hidden />{t.text}</div>; })}
    </div>
  );
}

/** GitHub Pages opens the demo for any unknown address, including pages inside the testnet version. */
function ToTestnet() {
  useEffect(() => location.replace(`${import.meta.env.BASE_URL}testnet/index.html`), []);
  return null;
}

function App() {
  const { data, offline, connectOpen } = useApp();
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <Header />
      {IS_DEMO && (
        <div className="banner demo">
          Demo with fictional people and test money. The contract runs on a private blockchain in your browser.
          <button onClick={() => confirm("Start the demo again? Everything you did in it will be erased.") && import("./chain/demoChain").then((d) => d.reset())}>Start again</button>
        </div>
      )}
      {offline && data && <div className="banner bad">Connection to the blockchain was lost. Showing the last known data.</div>}
      {data?.paused && <div className="banner">The administrator has paused the programme. Donations and vouchers are on hold. Refunds still work.</div>}
      <main id="main">
        {data ? (
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/campaigns" element={<Campaigns />} />
            <Route path="/campaigns/:id" element={<CampaignPage />} />
            <Route path="/ledger" element={<LedgerPage />} />
            <Route path="/join" element={<Join />} />
            <Route path="/workspace" element={<Workspace />} />
            {IS_DEMO && <Route path="/testnet/*" element={<ToTestnet />} />}
            <Route path="*" element={<div className="wrap page"><Empty title="Page not found"><Link to="/">Go to the home page</Link></Empty></div>} />
          </Routes>
        ) : (
          <div className="wrap page">
            {offline && !IS_DEMO
              ? <Empty title="The blockchain cannot be reached">{IS_LOCAL ? <>Start it with <code>npm run dev</code> in the project folder. This page will reconnect on its own.</> : "Check your internet connection. This page will reconnect on its own."}</Empty>
              : <p className="muted loading">{IS_DEMO ? "Preparing the demo blockchain. This takes a few seconds the first time…" : "Reading the blockchain…"}</p>}
          </div>
        )}
      </main>
      <footer className="site-footer"><div className="wrap"><span>ReliefChain</span><span className="muted">{CHAIN_NAME}. {HAS_FAUCET && "All money shown is test money with no value."}</span></div></footer>
      {connectOpen && <ConnectDialog />}
      <Toasts />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode><BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}><AppProvider><App /></AppProvider></BrowserRouter></StrictMode>,
);
