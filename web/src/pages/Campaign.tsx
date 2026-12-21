import { FileCheck2 } from "lucide-react";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FundsBar } from "../charts";
import { HAS_FAUCET } from "../chain/client";
import { fileHash } from "../chain/codes";
import { CampaignStatus, isClosed, isPublic, nowSeconds, same, type Campaign, type LedgerEvent } from "../chain/model";
import { useApp } from "../state";
import { CampaignBadge, Categories, Empty, Field, Form, Party, Stat, date, dateTime, parsePkr, pkr } from "../ui";
import { Progress } from "./Campaigns";
import { EventTable } from "./Ledger";
import { RefundButton } from "./Donor";

function Donate({ campaign: c }: { campaign: Campaign }) {
  const { act, account, balance, setConnectOpen, notify, role } = useApp();
  const amount = useRef<HTMLInputElement>(null);
  if (c.status !== CampaignStatus.Active) return null;
  if (c.deadline < nowSeconds()) return <div className="panel"><h2>Donations have closed</h2><p className="muted">The deadline was {date(c.deadline)}. The NGO can still issue vouchers from the money raised.</p></div>;
  return (
    <div className="panel">
      <h2>Donate</h2>
      {account ? (
        <Form submit="Donate" onSubmit={async (d) => {
          const value = parsePkr(d.get("amount"));
          if (value <= 0n) { notify("bad", "Enter an amount above zero."); return false; }
          if (value > balance) { notify("bad", `You have ${pkr(balance)}. ${HAS_FAUCET ? "Get free test money from the account menu." : "Add funds to your wallet first."}`); return false; }
          return act(`Donating ${pkr(value)}`, async ({ relief, token }) => {
            const to = await relief.getAddress();
            if (await token.allowance(account.address, to) < value) await (await token.approve(to, value)).wait();
            return relief.donate(c.id, value);
          });
        }}>
          <Field label="Amount in rupees (PKR)" hint={`Your balance: ${pkr(balance)}`}>
            <input ref={amount} name="amount" inputMode="decimal" placeholder="5000" required />
          </Field>
          <div className="quick">
            {[1000, 5000, 25000].map((n) => <button key={n} type="button" className="btn sm" onClick={() => { amount.current!.value = String(n); }}>{n.toLocaleString("en-US")}</button>)}
          </div>
          {role === "ngo" && <p className="muted small">You are signed in as an NGO. The donation will come from that wallet.</p>}
        </Form>
      ) : (
        <>
          <p className="lead">Sign in with a wallet to give. You can follow your donation from your workspace.</p>
          <button className="btn primary" onClick={() => setConnectOpen(true)}>Sign in to donate</button>
        </>
      )}
    </div>
  );
}

function Reports({ reports }: { reports: LedgerEvent[] }) {
  const [checked, setChecked] = useState<{ name: string; hash: string } | null>(null);
  const match = checked && reports.find((r) => r.args.evidenceHash === checked.hash);
  const blank = (hash: string) => /^0x0+$/.test(hash);
  return (
    <div className="panel">
      <h2>Reports from the field</h2>
      {reports.length ? (
        <ul className="feed">{reports.map((r) => (
          <li key={r.key}>
            <span className="report">{r.args.message}</span><span className="muted small" style={{ gridColumn: "auto" }}>{date(r.time)}</span>
            {!blank(r.args.evidenceHash) && <span className="muted small">Evidence fingerprint <span className="hash" title={r.args.evidenceHash}>{r.args.evidenceHash.slice(0, 18)}…</span></span>}
          </li>
        ))}</ul>
      ) : <p className="muted">The NGO has not posted a report yet.</p>}
      {reports.some((r) => !blank(r.args.evidenceHash)) && (
        <details className="table-view">
          <summary>Check a photo or receipt</summary>
          <p className="muted small" style={{ margin: "8px 0" }}>If the NGO sent you a file, choose it here to confirm it is the one they recorded. The file stays on your device.</p>
          <input type="file" aria-label="File to check" onChange={async (e) => {
            const file = e.target.files?.[0];
            setChecked(file ? { name: file.name, hash: await fileHash(file) } : null);
          }} />
          {checked && <p role="status" style={{ marginTop: 10, fontWeight: 600, display: "flex", gap: 8 }}>
            <FileCheck2 size={20} aria-hidden />{match ? `${checked.name} matches the report from ${dateTime(match.time)}.` : `${checked.name} does not match any report in this campaign.`}
          </p>}
        </details>
      )}
    </div>
  );
}

export function CampaignPage() {
  const { id } = useParams();
  const { data, account, role } = useApp();
  const c = data!.campaigns.find((x) => String(x.id) === id);
  if (!c || (!isPublic(c) && role !== "admin" && !same(c.ngo, account?.address))) {
    return <div className="wrap page"><Empty title="Campaign not found"><Link to="/campaigns">See all campaigns</Link></Empty></div>;
  }
  const events = data!.events.filter((e) => e.campaignId === c.id);
  return (
    <div className="wrap page">
      <header>
        <div className="actions" style={{ marginBottom: 12 }}><CampaignBadge campaign={c} /><span className="muted">{c.location}</span></div>
        <h1>{c.title}</h1>
        <p>{c.description}</p>
      </header>
      <div className="split">
        <div className="stack">
          <div className="panel"><h2>Where the money is</h2><FundsBar campaigns={[c]} /></div>
          <Reports reports={events.filter((e) => e.name === "FieldReport")} />
          <div className="panel"><h2>Every transaction</h2><EventTable events={events} hideCampaign pageSize={10} /></div>
        </div>
        <aside className="stack campaign-side">
          <div className="panel stack">
            <div className="stack" style={{ gap: 10 }}><Progress campaign={c} /></div>
            <dl className="stats" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <Stat label="Donors" value={c.donorCount} />
              <Stat label="Households helped" value={c.beneficiaryCount} />
            </dl>
            <div className="small"><span className="muted">Run by</span><br /><Party address={c.ngo} /></div>
            <div className="small"><span className="muted">Pays only for</span><br /><Categories mask={c.categories} /></div>
            <div className="small"><span className="muted">Limit per household</span><br />{pkr(c.maxPerBeneficiary)}</div>
            {!isClosed(c) && <div className="small"><span className="muted">Accepts donations until</span><br />{date(c.deadline)}</div>}
          </div>
          <Donate campaign={c} />
          {isClosed(c) && account && <RefundButton campaign={c} panel />}
        </aside>
      </div>
    </div>
  );
}
