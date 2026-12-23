import { Download } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CATEGORIES, CampaignStatus, OrgStatus, VoucherStatus, type LedgerEvent } from "../chain/model";
import { useApp } from "../state";
import { Empty, Party, Tx, dateTime, pkr } from "../ui";

const GROUPS: Record<string, string[]> = {
  Donations: ["Donated", "Refunded"],
  Vouchers: ["VoucherIssued", "VoucherRedeemed", "VoucherReleased"],
  "Campaigns and reports": ["CampaignCreated", "CampaignStatusChanged", "FieldReport"],
  "People and organisations": ["OrganisationApplied", "OrganisationStatusChanged", "BeneficiaryRegistered", "BeneficiaryStatusChanged"],
};
const KNOWN = new Set(Object.values(GROUPS).flat());

function describe(e: LedgerEvent): { what: string; who?: string } {
  const a = e.args;
  const voucher = `voucher ${String(a.voucherId ?? 0).padStart(5, "0")}`;
  switch (e.name) {
    case "Donated": return { what: "Donation received", who: a.donor };
    case "Refunded": return { what: "Unused money refunded", who: a.donor };
    case "VoucherIssued": return { what: `${CATEGORIES[a.category]} ${voucher} issued`, who: a.beneficiary };
    case "VoucherRedeemed": return { what: `Shop paid from ${voucher}`, who: a.vendor };
    case "VoucherReleased": return { what: `${voucher[0].toUpperCase()}${voucher.slice(1)} ${a.status === VoucherStatus.Expired ? "expired" : "withdrawn"}, money returned to campaign` };
    case "CampaignCreated": return { what: "Campaign proposed", who: a.ngo };
    case "CampaignStatusChanged": return { what: `Campaign ${a.status === CampaignStatus.Active ? "approved" : CampaignStatus[a.status].toLowerCase()}` };
    case "FieldReport": return { what: "Field report posted", who: a.ngo };
    case "OrganisationApplied": return { what: a.kind === 1 ? "NGO applied to join" : "Shop applied to join", who: a.account };
    case "OrganisationStatusChanged": return { what: `Organisation ${OrgStatus[a.status].toLowerCase()}`, who: a.account };
    case "BeneficiaryRegistered": return { what: "Household registered", who: a.beneficiary };
    case "BeneficiaryStatusChanged": return { what: a.active ? "Household reinstated" : "Household suspended", who: a.beneficiary };
    default: return { what: e.name };
  }
}
const money = (e: LedgerEvent): bigint | null => (typeof e.args.amount === "bigint" ? e.args.amount : null);

export function EventTable({ events, hideCampaign, pageSize = 25, empty }: { events: LedgerEvent[]; hideCampaign?: boolean; pageSize?: number; empty?: ReactNode }) {
  const { data } = useApp();
  const [limit, setLimit] = useState(pageSize);
  const rows = events.filter((e) => KNOWN.has(e.name));
  if (!rows.length) return <>{empty ?? <p className="muted">No transactions yet.</p>}</>;
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead><tr><th>When</th><th>What happened</th><th>Who</th>{!hideCampaign && <th>Campaign</th>}<th className="num">Amount</th><th className="num">Transaction</th></tr></thead>
          <tbody>
            {rows.slice(0, limit).map((e) => {
              const { what, who } = describe(e);
              const amount = money(e);
              return (
                <tr key={e.key}>
                  <td style={{ whiteSpace: "nowrap" }}>{dateTime(e.time)}</td>
                  <td>{what}</td>
                  <td>{who && <Party address={who} />}</td>
                  {!hideCampaign && <td>{e.campaignId !== null && <Link to={`/campaigns/${e.campaignId}`}>{data!.campaigns[e.campaignId]?.title}</Link>}</td>}
                  <td className="num">{amount !== null && pkr(amount)}</td>
                  <td className="num"><Tx hash={e.tx} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > limit && <button className="btn sm" style={{ marginTop: 16 }} onClick={() => setLimit(limit + pageSize)}>Show more ({rows.length - limit} left)</button>}
    </>
  );
}

function exportCsv(events: LedgerEvent[], titleOf: (id: number) => string) {
  // Quote every cell and neutralise leading formula characters, because names come from users.
  const cell = (v: unknown) => {
    const s = String(v ?? "");
    return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  const rows = events.map((e) => {
    const { what, who } = describe(e);
    const amount = money(e);
    return [new Date(e.time * 1000).toISOString(), what, who, e.campaignId === null ? "" : titleOf(e.campaignId), amount === null ? "" : Number(amount) / 1e6, e.block, e.tx];
  });
  const csv = [["Time (UTC)", "Event", "Wallet", "Campaign", "Amount (PKR)", "Block", "Transaction"], ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: `reliefchain-ledger-${new Date().toISOString().slice(0, 10)}.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function LedgerPage() {
  const { data, nameOf } = useApp();
  const [group, setGroup] = useState("");
  const [campaign, setCampaign] = useState("");
  const [text, setText] = useState("");
  const query = text.trim().toLowerCase();
  const events = data!.events.filter((e) => {
    if (!KNOWN.has(e.name) || (group && !GROUPS[group].includes(e.name))) return false;
    if (campaign && e.campaignId !== Number(campaign)) return false;
    if (!query) return true;
    const { what, who } = describe(e);
    return `${what} ${who ?? ""} ${who ? nameOf(who) : ""} ${e.tx}`.toLowerCase().includes(query);
  });
  return (
    <div className="wrap page">
      <header><h1>Public ledger</h1><p>Every donation, voucher and payment since the programme began. These records come straight from the blockchain and cannot be edited or deleted. Households appear only as wallet addresses.</p></header>
      <div className="filters">
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name, wallet or transaction" aria-label="Search the ledger" />
        <select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Type of record"><option value="">All records</option>{Object.keys(GROUPS).map((g) => <option key={g}>{g}</option>)}</select>
        <select value={campaign} onChange={(e) => setCampaign(e.target.value)} aria-label="Campaign"><option value="">All campaigns</option>{data!.campaigns.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select>
        <button className="btn" disabled={!events.length} onClick={() => exportCsv(events, (id) => data!.campaigns[id].title)}><Download size={18} />Download CSV</button>
      </div>
      <div className="panel"><EventTable key={`${group}${campaign}${query}`} events={events} empty={<Empty title="No records match">Clear a filter to see more.</Empty>} /></div>
    </div>
  );
}
