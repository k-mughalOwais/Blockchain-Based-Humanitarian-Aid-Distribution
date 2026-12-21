import { useApp } from "../state";
import { Empty } from "../ui";
import { Admin } from "./Admin";
import { Beneficiary } from "./Beneficiary";
import { Donor } from "./Donor";
import { Join } from "./Join";
import { Ngo } from "./Ngo";
import { Vendor } from "./Vendor";

export function Workspace() {
  const { account, role, nameOf, setConnectOpen } = useApp();
  if (!account) {
    return <div className="wrap page"><Empty title="Sign in to open your workspace"><button className="btn primary" style={{ marginTop: 12 }} onClick={() => setConnectOpen(true)}>Sign in</button></Empty></div>;
  }
  if (!role) return <div className="wrap page"><p className="muted loading">Loading your workspace…</p></div>;
  if (role === "applicant") return <Join />;
  const views = {
    admin: { title: "Administration", intro: "Verify organisations, approve campaigns and respond to problems. You cannot move or withdraw donated money.", View: Admin },
    ngo: { title: nameOf(account.address), intro: "Run campaigns, register households and issue vouchers.", View: Ngo },
    vendor: { title: nameOf(account.address), intro: "Accept a customer's payment code and get paid immediately.", View: Vendor },
    beneficiary: { title: "Your vouchers", intro: "Use these at any verified shop that supplies the right goods. There are no fees.", View: Beneficiary },
    donor: { title: "Your donations", intro: "See where your money is and what it has paid for.", View: Donor },
  } as const;
  const { title, intro, View } = views[role];
  // Keyed by wallet so switching accounts never carries over form state.
  return <div className="wrap page" key={account.address}><header><h1>{title}</h1><p>{intro}</p></header><View /></div>;
}
