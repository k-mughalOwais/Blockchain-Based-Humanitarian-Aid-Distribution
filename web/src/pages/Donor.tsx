import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FundsBar } from "../charts";
import { relief } from "../chain/client";
import { isClosed, same, sum, type Campaign } from "../chain/model";
import { useApp } from "../state";
import { CampaignBadge, Empty, Stat, plural, pkr } from "../ui";

function useRefundable(campaign: Campaign) {
  const { account, data } = useApp();
  const [amount, setAmount] = useState(0n);
  useEffect(() => {
    let current = true;
    if (account && isClosed(campaign)) {
      relief.refundable(campaign.id, account.address).then((v: bigint) => current && setAmount(v), () => {});
    } else setAmount(0n);
    return () => { current = false; };
  }, [account, campaign.id, data]);
  return amount;
}

/** Shown only when this donor has unused money to claim. */
export function RefundButton({ campaign, panel }: { campaign: Campaign; panel?: boolean }) {
  const { act, busy } = useApp();
  const amount = useRefundable(campaign);
  if (amount === 0n) return null;
  const button = (
    <button className="btn primary" disabled={busy} onClick={() => act(`Refunding ${pkr(amount)}`, (c) => c.relief.claimRefund(campaign.id))}>
      Claim {pkr(amount)} refund
    </button>
  );
  if (!panel) return button;
  return <div className="panel"><h2>Unused donation</h2><p className="lead">This campaign closed without using all of its money. Your share can be returned to your wallet.</p>{button}</div>;
}

/** Donations made by the signed-in wallet and what became of them. */
export function Donor() {
  const { data, account } = useApp();
  const mine = data!.events.filter((e) => e.name === "Donated" && same(e.args.donor, account!.address));
  if (!mine.length) return <Empty title="You have not donated yet"><Link to="/campaigns">Choose a campaign</Link> to get started.</Empty>;
  const given = new Map<number, bigint>();
  for (const e of mine) given.set(e.campaignId!, (given.get(e.campaignId!) ?? 0n) + e.args.amount);
  const campaigns = [...given.keys()].map((id) => data!.campaigns[id]);
  // Money is pooled, so a donor's delivered share is their fraction of what the campaign has spent.
  const delivered = sum(campaigns.map((c) => (c.raised > 0n ? (given.get(c.id)! * c.spent) / c.raised : 0n)));
  const refunded = sum(data!.events.filter((e) => e.name === "Refunded" && same(e.args.donor, account!.address)).map((e) => e.args.amount));
  return (
    <div className="stack">
      <dl className="stats panel">
        <Stat label="You have given" value={pkr(sum([...given.values()]))} />
        <Stat label="Your share already spent on aid" value={pkr(delivered)} />
        <Stat label="Campaigns supported" value={campaigns.length} />
        {refunded > 0n && <Stat label="Refunded to you" value={pkr(refunded)} />}
      </dl>
      {campaigns.map((c) => (
        <section className="panel" key={c.id}>
          <div className="section-head" style={{ marginBottom: 14 }}>
            <div>
              <h3><Link to={`/campaigns/${c.id}`}>{c.title}</Link></h3>
              <p className="small">You gave {pkr(given.get(c.id)!)}. {plural(c.beneficiaryCount, "household")} helped so far.</p>
            </div>
            <CampaignBadge campaign={c} />
          </div>
          <div className="stack"><FundsBar campaigns={[c]} /><div><RefundButton campaign={c} /></div></div>
        </section>
      ))}
    </div>
  );
}
