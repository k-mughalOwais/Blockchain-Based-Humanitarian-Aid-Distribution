import { Wallet, isAddress } from "ethers";
import { useState } from "react";
import { Link } from "react-router-dom";
import { FundsBar } from "../charts";
import { IS_LOCAL } from "../chain/client";
import { fileHash, identityHash } from "../chain/codes";
import { DEMO_REGISTRY_KEY } from "../chain/demo";
import {
  CATEGORIES, CampaignStatus, VoucherStatus, available, categoryList, isExpired, remaining, same, sum, type Campaign,
} from "../chain/model";
import { useApp } from "../state";
import {
  Address, Badge, CampaignBadge, CategoryPicker, Empty, Field, Form, Party, Stat, Tabs, VoucherBadge, date, dayInput, endOfDay, parsePkr, pickedMask, pkr,
} from "../ui";

const REGISTRY = "reliefchain.registryKey";
const ZERO_HASH = "0x" + "0".repeat(64);

function useMine() {
  const { data, account } = useApp();
  const campaigns = data!.campaigns.filter((c) => same(c.ngo, account!.address));
  return { campaigns, active: campaigns.filter((c) => c.status === CampaignStatus.Active) };
}

function CampaignSelect({ campaigns, value, onChange }: { campaigns: Campaign[]; value?: number; onChange?: (id: number) => void }) {
  return (
    <Field label="Campaign">
      <select name="campaign" value={value} onChange={onChange && ((e) => onChange(Number(e.target.value)))}>
        {campaigns.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
      </select>
    </Field>
  );
}

function MyCampaigns() {
  const { act, busy } = useApp();
  const { campaigns } = useMine();
  if (!campaigns.length) return <Empty title="No campaigns yet">Open the New campaign tab to propose your first one.</Empty>;
  return (
    <div className="stack">{[...campaigns].reverse().map((c) => (
      <section key={c.id} className="panel">
        <div className="section-head" style={{ marginBottom: 14 }}>
          <div><h3><Link to={`/campaigns/${c.id}`}>{c.title}</Link></h3><p className="small">{pkr(c.raised)} raised of {pkr(c.goal)}. {pkr(available(c))} ready to allocate.</p></div>
          <div className="actions" style={{ alignItems: "center" }}>
            <CampaignBadge campaign={c} />
            {c.status === CampaignStatus.Active && <button className="btn sm" disabled={busy} onClick={() => {
              if (confirm(`Complete "${c.title}"? This cannot be undone. No more donations or vouchers. Donors will be able to claim unused money.`)) act("Completing campaign", (x) => x.relief.closeCampaign(c.id));
            }}>Complete campaign</button>}
          </div>
        </div>
        <FundsBar campaigns={[c]} />
      </section>
    ))}</div>
  );
}

function NewCampaign() {
  const { act, notify } = useApp();
  return (
    <div className="panel" style={{ maxWidth: 760 }}>
      <h2>Propose a campaign</h2>
      <p className="lead">These details are public and cannot be changed later. The administrator approves the campaign before it can accept donations.</p>
      <Form submit="Send for approval" onSubmit={async (d) => {
        const mask = pickedMask(d), goal = parsePkr(d.get("goal")), cap = parsePkr(d.get("cap"));
        const problem = !mask ? "Choose at least one type of aid."
          : goal <= 0n || cap <= 0n ? "Enter amounts above zero."
          : cap > goal ? "The household limit cannot be more than the goal." : "";
        if (problem) { notify("bad", problem); return false; }
        return act("Proposing campaign", (c) => c.relief.createCampaign(d.get("title"), d.get("location"), d.get("description"), mask, goal, cap, endOfDay(d.get("deadline"))));
      }}>
        <Field label="Title"><input name="title" required maxLength={90} /></Field>
        <Field label="Location"><input name="location" required maxLength={80} /></Field>
        <Field label="Description" hint="Who needs help, and what the money will pay for."><textarea name="description" required maxLength={1000} /></Field>
        <CategoryPicker legend="Types of aid" hint="Vouchers can only be issued for these." />
        <div className="row">
          <Field label="Goal (PKR)"><input name="goal" inputMode="decimal" required placeholder="2000000" /></Field>
          <Field label="Limit per household (PKR)" hint="Total a single household can receive."><input name="cap" inputMode="decimal" required placeholder="50000" /></Field>
          <Field label="Accept donations until"><input name="deadline" type="date" required min={dayInput(0)} defaultValue={dayInput(30)} /></Field>
        </div>
      </Form>
    </div>
  );
}

function Households() {
  const { data, account, act, notify, setLabel } = useApp();
  const [wallet, setWallet] = useState("");
  const [card, setCard] = useState<{ address: string; key: string } | null>(null);
  const mine = data!.beneficiaries.filter((b) => same(b.registeredBy, account!.address));
  return (
    <div className="split">
      <div className="panel">
        <h2>Households you registered</h2>
        {mine.length ? <div className="table-wrap"><table>
          <thead><tr><th>Household</th><th>Registered</th><th className="num">Vouchers given</th><th>Status</th></tr></thead>
          <tbody>{mine.map((b) => (
            <tr key={b.account}><td><Party address={b.account} /></td><td style={{ whiteSpace: "nowrap" }}>{date(b.registeredAt)}</td>
              <td className="num">{pkr(sum(data!.vouchers.filter((v) => same(v.beneficiary, b.account)).map((v) => v.amount)))}</td>
              <td><Badge tone={b.active ? "good" : "bad"}>{b.active ? "Active" : "Suspended"}</Badge></td></tr>
          ))}</tbody>
        </table></div> : <p className="muted">None yet. Register the first household with the form.</p>}
      </div>
      <div className="panel">
        <h2>Register a household</h2>
        <p className="lead">The identity number is never published. Only a keyed fingerprint is stored, which stops the same person registering twice.</p>
        <Form submit="Register household" onSubmit={async (d) => {
          const address = wallet.trim(), key = String(d.get("key")), label = String(d.get("label")).trim();
          if (!isAddress(address)) { notify("bad", "That is not a valid wallet address."); return false; }
          localStorage.setItem(REGISTRY, key);
          const ok = await act("Registering household", (c) => c.relief.registerBeneficiary(address, identityHash(key, String(d.get("idNumber")))));
          if (ok) { if (label) setLabel(address, label); setWallet(""); }
          return ok;
        }}>
          <Field label="Wallet address"><input value={wallet} onChange={(e) => setWallet(e.target.value)} required placeholder="0x…" autoComplete="off" spellCheck={false} /></Field>
          <button type="button" className="btn sm" onClick={() => {
            const w = Wallet.createRandom();
            setWallet(w.address);
            setCard({ address: w.address, key: w.privateKey });
          }}>They have no wallet: create an aid card</button>
          {card && (
            <div className="key-box">
              <b>Aid card key</b><code>{card.key}</code>
              <span className="small">For wallet <Address value={card.address} />. Print this and hand it to the household. Anyone with the key can use their vouchers, and it will not be shown again.</span>
              <button type="button" className="btn sm" onClick={() => setCard(null)}>I have handed it over</button>
            </div>
          )}
          <Field label="National identity number"><input name="idNumber" required minLength={5} autoComplete="off" /></Field>
          <Field label="Name or label" hint="Saved only in this browser, so you can recognise them."><input name="label" maxLength={60} autoComplete="off" /></Field>
          <Field label="Registry key" hint="The secret shared between participating NGOs. It must be the same everywhere for duplicates to be found.">
            <input name="key" type="password" required autoComplete="off" defaultValue={localStorage.getItem(REGISTRY) ?? (IS_LOCAL ? DEMO_REGISTRY_KEY : "")} />
          </Field>
        </Form>
      </div>
    </div>
  );
}

function IssueVouchers() {
  const { data, act, notify, nameOf } = useApp();
  const { active } = useMine();
  const [id, setId] = useState(active[0]?.id);
  const [picked, setPicked] = useState<string[]>([]);
  const [amount, setAmount] = useState("");
  const c = active.find((x) => x.id === id) ?? active[0];
  if (!c) return <Empty title="No active campaign">You can issue vouchers once a campaign has been approved.</Empty>;
  const people = data!.beneficiaries.filter((b) => b.active);
  const given = (who: string) => sum(data!.vouchers.filter((v) => v.campaignId === c.id && v.beneficiary === who)
    .map((v) => (v.status === VoucherStatus.Active || v.status === VoucherStatus.Redeemed ? v.amount : v.redeemed)));
  const each = parsePkr(amount);
  const total = each * BigInt(picked.length);
  const over = picked.find((p) => given(p) + each > c.maxPerBeneficiary);
  const problem = total > available(c) ? `The campaign has only ${pkr(available(c))} available.`
    : over ? `${nameOf(over)} would go over the ${pkr(c.maxPerBeneficiary)} household limit.` : "";
  return (
    <div className="panel" style={{ maxWidth: 760 }}>
      <h2>Issue vouchers</h2>
      <Form submit={picked.length > 1 ? `Issue ${picked.length} vouchers` : "Issue voucher"} disabled={!!problem} onSubmit={async (d) => {
        if (!picked.length || each <= 0n) { notify("bad", "Choose at least one household and an amount above zero."); return false; }
        const ok = await act("Issuing vouchers", (x) => x.relief.issueVouchers(c.id, picked, each, Number(d.get("aid")), endOfDay(d.get("expiry"))));
        if (ok) { setPicked([]); setAmount(""); }
        return ok;
      }}>
        <CampaignSelect campaigns={active} value={c.id} onChange={setId} />
        <p className="muted small">{pkr(available(c))} available. Limit {pkr(c.maxPerBeneficiary)} per household.</p>
        <fieldset className="field"><legend>Households</legend>
          {people.length ? <div className="choose">{people.map((b) => (
            <label key={b.account}>
              <input type="checkbox" checked={picked.includes(b.account)} onChange={(e) => setPicked(e.target.checked ? [...picked, b.account] : picked.filter((p) => p !== b.account))} />
              <Party address={b.account} /><small>{pkr(given(b.account))} so far</small>
            </label>
          ))}</div> : <p className="muted">Register a household first.</p>}
        </fieldset>
        <div className="row">
          <Field label="Amount for each household (PKR)"><input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" required placeholder="10000" /></Field>
          <Field label="Type of aid"><select name="aid" key={c.id}>{categoryList(c.categories).map((i) => <option key={i} value={i}>{CATEGORIES[i]}</option>)}</select></Field>
          <Field label="Use by"><input name="expiry" type="date" required min={dayInput(0)} max={dayInput(364)} defaultValue={dayInput(30)} /></Field>
        </div>
        <p role="status" style={{ fontWeight: 600, color: problem ? "var(--bad)" : undefined }}>{problem || (total > 0n ? `Total: ${pkr(total)}` : "")}</p>
      </Form>
    </div>
  );
}

function Vouchers() {
  const { data, act, busy } = useApp();
  const { campaigns } = useMine();
  const ids = new Set(campaigns.map((c) => c.id));
  const mine = data!.vouchers.filter((v) => ids.has(v.campaignId)).reverse();
  if (!mine.length) return <Empty title="No vouchers issued yet" />;
  return (
    <div className="panel table-wrap"><table>
      <thead><tr><th>Voucher</th><th>Household</th><th>Aid</th><th className="num">Used</th><th>Use by</th><th>Status</th><th /></tr></thead>
      <tbody>{mine.map((v) => (
        <tr key={v.id}>
          <td className="num" style={{ textAlign: "left" }}>{String(v.id).padStart(5, "0")}</td><td><Party address={v.beneficiary} /></td><td>{CATEGORIES[v.category]}</td>
          <td className="num">{pkr(v.redeemed)} of {pkr(v.amount)}</td><td style={{ whiteSpace: "nowrap" }}>{date(v.expiresAt)}</td><td><VoucherBadge voucher={v} /></td>
          <td><div className="actions">
            {isExpired(v) && <button className="btn sm" disabled={busy} onClick={() => act("Returning money to campaign", (c) => c.relief.reclaimExpired(v.id))}>Return money</button>}
            {v.status === VoucherStatus.Active && !isExpired(v) && <button className="btn sm danger" disabled={busy} onClick={() => {
              if (confirm(`Withdraw this voucher? The household loses the remaining ${pkr(remaining(v))}, which goes back to the campaign.`)) act("Withdrawing voucher", (c) => c.relief.revokeVoucher(v.id));
            }}>Withdraw</button>}
          </div></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

function Report() {
  const { act } = useApp();
  const { active, campaigns } = useMine();
  const choices = active.length ? active : campaigns.filter((c) => c.status === CampaignStatus.Completed);
  if (!choices.length) return <Empty title="No campaign to report on" />;
  return (
    <div className="panel" style={{ maxWidth: 760 }}>
      <h2>Post a field report</h2>
      <p className="lead">Tell donors what happened. Do not include names or other personal details, because reports are public and permanent.</p>
      <Form submit="Post report" onSubmit={async (d) => {
        const file = d.get("file") as File;
        const hash = file?.size ? await fileHash(file) : ZERO_HASH;
        return act("Posting report", (c) => c.relief.postReport(Number(d.get("campaign")), d.get("message"), hash));
      }}>
        <CampaignSelect campaigns={choices} />
        <Field label="What happened"><textarea name="message" required maxLength={600} /></Field>
        <Field label="Photo or receipt (optional)" hint="The file is not uploaded. Its fingerprint is recorded, so anyone you send the file to can confirm it is unchanged."><input name="file" type="file" /></Field>
      </Form>
    </div>
  );
}

export function Ngo() {
  const { campaigns, active } = useMine();
  return (
    <>
      <dl className="stats panel" style={{ marginBottom: 26 }}>
        <Stat label="Raised" value={pkr(sum(campaigns.map((c) => c.raised)))} />
        <Stat label="Ready to allocate" value={pkr(sum(active.map(available)))} />
        <Stat label="Held in vouchers" value={pkr(sum(campaigns.map((c) => c.reserved)))} />
        <Stat label="Paid to shops" value={pkr(sum(campaigns.map((c) => c.spent)))} />
      </dl>
      <Tabs tabs={[
        { id: "campaigns", label: "Campaigns", content: <MyCampaigns /> },
        { id: "issue", label: "Issue vouchers", content: <IssueVouchers /> },
        { id: "vouchers", label: "Vouchers", content: <Vouchers /> },
        { id: "households", label: "Households", content: <Households /> },
        { id: "report", label: "Field report", content: <Report /> },
        { id: "new", label: "New campaign", content: <NewCampaign /> },
      ]} />
    </>
  );
}
