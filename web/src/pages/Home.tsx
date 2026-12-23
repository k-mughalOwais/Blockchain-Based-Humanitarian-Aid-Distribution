import { Link } from "react-router-dom";
import { CategoryChart, FlowChart, FundsBar } from "../charts";
import { CampaignStatus, OrgKind, OrgStatus, isPublic, nowSeconds, sum, type Snapshot } from "../chain/model";
import { CampaignCard } from "./Campaigns";
import { useApp } from "../state";
import { Coupon, Empty, Stat, plural, pkr } from "../ui";

/** The most recent voucher that has actually been spent, with the path its money took. */
function Trace({ data }: { data: Snapshot }) {
  const { nameOf } = useApp();
  const paid = data.events.find((e) => e.name === "VoucherRedeemed");
  const voucher = paid && data.vouchers[paid.args.voucherId];
  if (!paid || !voucher) return null;
  const campaign = data.campaigns[voucher.campaignId];
  return (
    <div className="trace">
      <p>The latest voucher used, read live from the blockchain</p>
      <Coupon voucher={voucher} title={campaign.title} />
      <ol className="trace-steps">
        <li><b>{plural(campaign.donorCount, "donor")}</b> gave {pkr(campaign.raised)} to this campaign</li>
        <li><b>{nameOf(campaign.ngo)}</b> issued this {pkr(voucher.amount)} voucher to a registered household</li>
        <li><b>{nameOf(paid.args.vendor)}</b> supplied goods and was paid {pkr(paid.args.amount)}</li>
      </ol>
    </div>
  );
}

export function Home() {
  const { data } = useApp();
  const campaigns = data!.campaigns.filter(isPublic);
  // Only campaigns that can still take a donation, the ones closing soonest first.
  const open = campaigns.filter((c) => c.status === CampaignStatus.Active && c.deadline > nowSeconds()).sort((a, b) => a.deadline - b.deadline);
  const verified = data!.organisations.filter((o) => o.status === OrgStatus.Approved);
  const households = new Set(data!.vouchers.map((v) => v.beneficiary)).size;
  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div className="hero-text">
            <h1>Donations that can only be spent on aid.</h1>
            <p>Your money is held by a public contract, not by a charity's bank account. It leaves only when a registered household uses a voucher at a verified shop.</p>
            <div className="actions">
              <Link className="btn amber" to="/campaigns">Choose a campaign</Link>
              <Link className="btn on-blue" to="/ledger">See every payment</Link>
            </div>
          </div>
          <Trace data={data!} />
        </div>
      </section>

      <section className="totals" aria-label="Totals across all campaigns">
        <div className="wrap">
          <dl className="stats">
            <Stat label="Donated" value={pkr(sum(campaigns.map((c) => c.raised)))} />
            <Stat label="Paid to shops for aid" value={pkr(sum(campaigns.map((c) => c.spent)))} />
            <Stat label="Households helped" value={households} />
            <Stat label="Verified NGOs" value={verified.filter((o) => o.kind === OrgKind.NGO).length} />
            <Stat label="Verified shops" value={verified.filter((o) => o.kind === OrgKind.Vendor).length} />
          </dl>
          <FundsBar campaigns={campaigns} />
        </div>
      </section>

      <section className="wrap section">
        <div className="section-head"><h2>Campaigns that need support</h2><Link to="/campaigns">All campaigns</Link></div>
        {open.length
          ? <div className="cards">{open.slice(0, 3).map((c) => <CampaignCard key={c.id} campaign={c} />)}</div>
          : <Empty title="No open campaigns yet">Campaigns appear here once a verified NGO proposes one and it is approved. <Link to="/join">Join as an NGO or shop</Link></Empty>}
      </section>

      <section className="wrap section">
        <div className="section-head"><h2>How a donation becomes aid</h2></div>
        <ol className="how">
          <li><h3>You donate</h3><p>The contract holds the money. Neither the NGO nor the administrator can withdraw it.</p></li>
          <li><h3>An NGO issues vouchers</h3><p>Each voucher goes to one registered household, for one type of aid, up to a fixed limit.</p></li>
          <li><h3>The household chooses a shop</h3><p>They approve the exact amount with a one-time code. They pay no fees.</p></li>
          <li><h3>The shop is paid at once</h3><p>Expired vouchers go back to the campaign. When it closes, unused money goes back to donors.</p></li>
        </ol>
      </section>

      {data!.events.some((e) => e.name === "VoucherRedeemed") && <section className="wrap section">
        <div className="halves">
          <div className="panel"><h2>Donations and payments over time (PKR)</h2><FlowChart events={data!.events} /></div>
          <div className="panel"><h2>What the money paid for</h2><CategoryChart events={data!.events} /></div>
        </div>
      </section>}
    </>
  );
}
