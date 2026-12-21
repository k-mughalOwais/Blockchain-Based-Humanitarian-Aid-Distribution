import { useState } from "react";
import { Link } from "react-router-dom";
import { OrgKind, OrgStatus } from "../chain/model";
import { useApp } from "../state";
import { Categories, CategoryPicker, Empty, Field, Form, OrgBadge, date, pickedMask } from "../ui";

function Application() {
  const { act, notify } = useApp();
  const [kind, setKind] = useState<OrgKind>(OrgKind.NGO);
  const vendor = kind === OrgKind.Vendor;
  return (
    <div className="panel" style={{ maxWidth: 720 }}>
      <Form submit="Send application" onSubmit={async (d) => {
        const mask = vendor ? pickedMask(d) : 0;
        if (vendor && !mask) { notify("bad", "Choose at least one type of goods you supply."); return false; }
        return act("Sending application", (c) => c.relief.applyAsOrganisation(kind, d.get("name"), d.get("location"), d.get("details"), mask));
      }}>
        <fieldset className="field picks">
          <legend>I represent</legend>
          <div>
            <label><input type="radio" name="kind" checked={!vendor} onChange={() => setKind(OrgKind.NGO)} />An NGO that distributes aid</label>
            <label><input type="radio" name="kind" checked={vendor} onChange={() => setKind(OrgKind.Vendor)} />A shop that supplies goods</label>
          </div>
        </fieldset>
        <Field label={vendor ? "Shop name" : "Organisation name"}><input name="name" required maxLength={80} autoComplete="organization" /></Field>
        <Field label="City and region"><input name="location" required maxLength={80} /></Field>
        <Field label="What you do" hint="Include a registration number so the administrator can verify you. This text is public."><textarea name="details" required maxLength={500} /></Field>
        {vendor && <CategoryPicker legend="Goods you supply" hint="You can only accept vouchers for these types of aid." />}
      </Form>
    </div>
  );
}

export function Join() {
  const { account, role, org, setConnectOpen } = useApp();
  let content;
  if (!account) {
    content = <Empty title="Sign in to apply"><button className="btn primary" style={{ marginTop: 12 }} onClick={() => setConnectOpen(true)}>Sign in</button></Empty>;
  } else if (org && org.status !== OrgStatus.Rejected) {
    content = (
      <div className="panel" style={{ maxWidth: 720 }}>
        <div className="section-head" style={{ marginBottom: 8 }}><h2>{org.name}</h2><OrgBadge status={org.status} /></div>
        <p className="muted">Applied on {date(org.appliedAt)} from {org.location}.</p>
        {org.categories > 0 && <p style={{ marginTop: 12 }}><Categories mask={org.categories} /></p>}
        <p style={{ marginTop: 16 }}>
          {org.status === OrgStatus.Pending && "The administrator is reviewing your application. This page updates when they decide."}
          {org.status === OrgStatus.Suspended && "Your organisation is suspended. Contact the programme administrator."}
          {org.status === OrgStatus.Approved && <Link to="/workspace">Go to your workspace</Link>}
        </p>
      </div>
    );
  } else if (role === "beneficiary" || role === "admin") {
    content = <Empty title="This wallet already has a role">Use a different wallet to register an organisation.</Empty>;
  } else {
    content = <>{org && <p style={{ marginBottom: 18 }}><OrgBadge status={org.status} /> Your last application was rejected. You can correct it and apply again.</p>}<Application /></>;
  }
  return (
    <div className="wrap page">
      <header><h1>Join as an NGO or shop</h1><p>NGOs run campaigns and issue vouchers. Shops accept vouchers and are paid straight away. The administrator checks each application.</p></header>
      {content}
    </div>
  );
}
