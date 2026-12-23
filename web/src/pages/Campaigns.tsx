import { useState } from "react";
import { Link } from "react-router-dom";
import { CATEGORIES, CampaignStatus, hasCategory, isPublic, nowSeconds, type Campaign } from "../chain/model";
import { useApp } from "../state";
import { CampaignBadge, Categories, Empty, percent, plural, pkr } from "../ui";

export function Progress({ campaign: c }: { campaign: Campaign }) {
  const share = percent(c.raised, c.goal);
  return (
    <>
      <div className="raised"><b>{pkr(c.raised)}</b><span className="muted">{Math.round(share)}% of {pkr(c.goal)}</span></div>
      <div className="meter" role="img" aria-label={`${Math.round(share)}% of the goal raised`}><i style={{ width: `${Math.min(100, share)}%` }} /></div>
    </>
  );
}

export function CampaignCard({ campaign: c }: { campaign: Campaign }) {
  const { nameOf } = useApp();
  const days = Math.ceil((c.deadline - nowSeconds()) / 86_400);
  return (
    <Link to={`/campaigns/${c.id}`} className="card">
      <div className="card-top"><CampaignBadge campaign={c} /><span className="muted small">{c.location}</span></div>
      <h3>{c.title}</h3>
      <p className="muted small grow">By {nameOf(c.ngo)}</p>
      <Categories mask={c.categories} />
      <Progress campaign={c} />
      <p className="muted small">
        {plural(c.donorCount, "donor")}, {plural(c.beneficiaryCount, "household")} helped
        {c.status === CampaignStatus.Active && days > 0 && <>, {plural(days, "day")} left</>}
      </p>
    </Link>
  );
}

export function Campaigns() {
  const { data, nameOf } = useApp();
  const [text, setText] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const query = text.trim().toLowerCase();
  const shown = data!.campaigns.filter((c) =>
    isPublic(c)
    && (!category || hasCategory(c.categories, Number(category)))
    && (!status || (status === "open") === (c.status === CampaignStatus.Active))
    && `${c.title} ${c.location} ${nameOf(c.ngo)}`.toLowerCase().includes(query),
  ).sort((a, b) => Number(b.status === CampaignStatus.Active) - Number(a.status === CampaignStatus.Active) || b.id - a.id);
  return (
    <div className="wrap page">
      <header><h1>Campaigns</h1><p>Every campaign is run by a verified NGO and was approved before it could accept money.</p></header>
      <div className="filters">
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name, place or NGO" aria-label="Search campaigns" />
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Type of aid">
          <option value="">All types of aid</option>
          {CATEGORIES.map((c, i) => <option key={c} value={i}>{c}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">Open and closed</option><option value="open">Open</option><option value="closed">Closed</option>
        </select>
      </div>
      {!!shown.length && <p className="muted small" role="status" style={{ marginBottom: 14 }}>{plural(shown.length, "campaign")} shown</p>}
      {shown.length
        ? <div className="cards">{shown.map((c) => <CampaignCard key={c.id} campaign={c} />)}</div>
        : <Empty title="No campaigns match">Try a different search or type of aid.</Empty>}
    </div>
  );
}
