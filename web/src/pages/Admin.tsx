import { Link } from "react-router-dom";
import { CampaignStatus, OrgKind, OrgStatus, isExpired, remaining, same, sum, type Organisation } from "../chain/model";
import { useApp } from "../state";
import { Address, Badge, CampaignBadge, Categories, Empty, OrgBadge, Party, Stat, Tabs, date, pkr } from "../ui";
import { Donor } from "./Donor";

const kindName = (o: Organisation) => (o.kind === OrgKind.NGO ? "NGO" : "Shop");

function Review() {
  const { data, act, busy, nameOf } = useApp();
  const orgs = data!.organisations.filter((o) => o.status === OrgStatus.Pending);
  const campaigns = data!.campaigns.filter((c) => c.status === CampaignStatus.Pending);
  if (!orgs.length && !campaigns.length) return <Empty title="Nothing to review">New applications and campaigns will appear here.</Empty>;
  const decide = (o: Organisation, status: OrgStatus) =>
    act(`${status === OrgStatus.Approved ? "Approving" : "Rejecting"} ${o.name}`, (c) => c.relief.setOrganisationStatus(o.account, status));
  return (
    <div className="stack">
      {!!orgs.length && (
        <section className="panel"><h2>Applications to join</h2>
          <ul className="items">{orgs.map((o) => (
            <li key={o.account}>
              <div>
                <h3>{o.name}</h3>
                <p className="muted small">{kindName(o)} in {o.location}. Applied {date(o.appliedAt)}. <Address value={o.account} /></p>
                <p style={{ margin: "6px 0" }}>{o.details}</p>
                {o.categories > 0 && <Categories mask={o.categories} />}
              </div>
              <div className="actions">
                <button className="btn sm primary" disabled={busy} onClick={() => decide(o, OrgStatus.Approved)}>Approve</button>
                <button className="btn sm danger" disabled={busy} onClick={() => decide(o, OrgStatus.Rejected)}>Reject</button>
              </div>
            </li>
          ))}</ul>
        </section>
      )}
      {!!campaigns.length && (
        <section className="panel"><h2>Proposed campaigns</h2>
          <ul className="items">{campaigns.map((c) => (
            <li key={c.id}>
              <div>
                <h3><Link to={`/campaigns/${c.id}`}>{c.title}</Link></h3>
                <p className="muted small">{nameOf(c.ngo)}, {c.location}. Goal {pkr(c.goal)}, up to {pkr(c.maxPerBeneficiary)} per household, donations until {date(c.deadline)}.</p>
                <p style={{ margin: "6px 0" }}>{c.description}</p>
                <Categories mask={c.categories} />
              </div>
              <div className="actions">
                <button className="btn sm primary" disabled={busy} onClick={() => act("Approving campaign", (x) => x.relief.reviewCampaign(c.id, true))}>Approve</button>
                <button className="btn sm danger" disabled={busy} onClick={() => act("Rejecting campaign", (x) => x.relief.reviewCampaign(c.id, false))}>Reject</button>
              </div>
            </li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

function Organisations() {
  const { data, act, busy } = useApp();
  return (
    <div className="panel table-wrap"><table>
      <thead><tr><th>Organisation</th><th>Type</th><th>Location</th><th>Status</th><th /></tr></thead>
      <tbody>{data!.organisations.map((o) => (
        <tr key={o.account}>
          <td><Party address={o.account} /></td><td>{kindName(o)}</td><td>{o.location}</td><td><OrgBadge status={o.status} /></td>
          <td><div className="actions">
            {o.status === OrgStatus.Approved && <button className="btn sm danger" disabled={busy} onClick={() => act(`Suspending ${o.name}`, (c) => c.relief.setOrganisationStatus(o.account, OrgStatus.Suspended))}>Suspend</button>}
            {o.status === OrgStatus.Suspended && <button className="btn sm" disabled={busy} onClick={() => act(`Reinstating ${o.name}`, (c) => c.relief.setOrganisationStatus(o.account, OrgStatus.Approved))}>Reinstate</button>}
          </div></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

function Campaigns() {
  const { data, act, busy, nameOf } = useApp();
  return (
    <div className="panel table-wrap"><table>
      <thead><tr><th>Campaign</th><th>Status</th><th className="num">Raised</th><th className="num">Paid out</th><th /></tr></thead>
      <tbody>{data!.campaigns.map((c) => (
        <tr key={c.id}>
          <td><Link to={`/campaigns/${c.id}`}>{c.title}</Link><br /><span className="muted small">{nameOf(c.ngo)}</span></td>
          <td><CampaignBadge campaign={c} /></td><td className="num">{pkr(c.raised)}</td><td className="num">{pkr(c.spent)}</td>
          <td><div className="actions">{c.status === CampaignStatus.Active && (
            <button className="btn sm danger" disabled={busy} onClick={() => {
              if (confirm(`Cancel "${c.title}"? This cannot be undone. Donors will be able to claim unused money. Vouchers already issued stay valid.`)) act("Cancelling campaign", (x) => x.relief.closeCampaign(c.id));
            }}>Cancel</button>
          )}</div></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

function Households() {
  const { data, act, busy, nameOf } = useApp();
  if (!data!.beneficiaries.length) return <Empty title="No households registered yet" />;
  return (
    <div className="panel table-wrap"><table>
      <thead><tr><th>Household</th><th>Registered by</th><th>Date</th><th className="num">Vouchers received</th><th>Status</th><th /></tr></thead>
      <tbody>{data!.beneficiaries.map((b) => (
        <tr key={b.account}>
          <td><Party address={b.account} /></td><td>{nameOf(b.registeredBy)}</td><td style={{ whiteSpace: "nowrap" }}>{date(b.registeredAt)}</td>
          <td className="num">{pkr(sum(data!.vouchers.filter((v) => same(v.beneficiary, b.account)).map((v) => v.amount)))}</td>
          <td><Badge tone={b.active ? "good" : "bad"}>{b.active ? "Active" : "Suspended"}</Badge></td>
          <td><div className="actions"><button className={`btn sm ${b.active ? "danger" : ""}`} disabled={busy}
            onClick={() => act(b.active ? "Suspending household" : "Reinstating household", (c) => c.relief.setBeneficiaryActive(b.account, !b.active))}>{b.active ? "Suspend" : "Reinstate"}</button></div></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

function Safety() {
  const { data, act, busy } = useApp();
  const expired = data!.vouchers.filter(isExpired);
  return (
    <div className="halves">
      <section className="panel">
        <h2>Pause the programme</h2>
        <p className="lead">Stops donations, new vouchers and payments to shops. Use this if you suspect a security problem. Donors can still claim refunds.</p>
        <button className={`btn ${data!.paused ? "primary" : "danger"}`} disabled={busy}
          onClick={() => act(data!.paused ? "Resuming programme" : "Pausing programme", (c) => (data!.paused ? c.relief.unpause() : c.relief.pause()))}>
          {data!.paused ? "Resume programme" : "Pause programme"}
        </button>
      </section>
      <section className="panel">
        <h2>Expired vouchers</h2>
        {expired.length ? (
          <ul className="items">{expired.map((v) => (
            <li key={v.id}><div><b>Voucher {String(v.id).padStart(5, "0")}</b><p className="muted small">{pkr(remaining(v))} unspent, expired {date(v.expiresAt)}</p></div>
              <button className="btn sm" disabled={busy} onClick={() => act("Returning money to campaign", (c) => c.relief.reclaimExpired(v.id))}>Return to campaign</button></li>
          ))}</ul>
        ) : <p className="muted">No expired vouchers hold money.</p>}
      </section>
    </div>
  );
}

export function Admin() {
  const { data, account } = useApp();
  const waiting = data!.organisations.filter((o) => o.status === OrgStatus.Pending).length + data!.campaigns.filter((c) => c.status === CampaignStatus.Pending).length;
  const held = sum(data!.campaigns.map((c) => c.raised - c.spent - c.refunded));
  const donated = data!.events.some((e) => e.name === "Donated" && same(e.args.donor, account!.address));
  return (
    <>
      <dl className="stats panel" style={{ marginBottom: 26 }}>
        <Stat label="Waiting for review" value={waiting} />
        <Stat label="Held by the contract" value={pkr(held)} />
        <Stat label="Active campaigns" value={data!.campaigns.filter((c) => c.status === CampaignStatus.Active).length} />
        <Stat label="Registered households" value={data!.beneficiaries.length} />
      </dl>
      <Tabs tabs={[
        { id: "review", label: "Review", count: waiting, content: <Review /> },
        { id: "organisations", label: "Organisations", content: <Organisations /> },
        { id: "campaigns", label: "Campaigns", content: <Campaigns /> },
        { id: "households", label: "Households", content: <Households /> },
        { id: "safety", label: "Safety", count: data!.vouchers.filter(isExpired).length, content: <Safety /> },
        ...(donated ? [{ id: "donations", label: "My donations", content: <Donor /> }] : []),
      ]} />
    </>
  );
}
