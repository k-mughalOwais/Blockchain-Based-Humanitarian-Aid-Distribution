import { parseUnits } from "ethers";
import { BookOpen, Droplets, HeartPulse, Tent, Wheat, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { EXPLORER_URL } from "./chain/client";
import {
  CATEGORIES, CampaignStatus, OrgStatus, VoucherStatus, categoryList, isExpired, remaining, type Campaign, type Voucher,
} from "./chain/model";
import { useApp } from "./state";

// --------------------------------------------------------------- formatting

/** Rupees, for example "PKR 13,250". The space does not break across lines. */
export function pkr(amount: bigint) {
  const n = Number(amount) / 1e6;
  return `PKR\u00a0${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
export const parsePkr = (text: unknown) => {
  try { return parseUnits(String(text).replace(/PKR|Rs\.?|[,\s]/gi, ""), 6); } catch { return 0n; }
};
export const date = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const dateTime = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
/** yyyy-mm-dd in local time, `days` from today, for date inputs. */
export const dayInput = (days: number) => {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const endOfDay = (value: unknown) => Math.floor(new Date(`${value}T23:59:59`).getTime() / 1000);
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
export const percent = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 1000n) / whole) / 10);

export const CATEGORY_ICONS: LucideIcon[] = [Wheat, Droplets, HeartPulse, Tent, BookOpen];

// ------------------------------------------------------------------- pieces

export function Category({ id }: { id: number }) {
  const Icon = CATEGORY_ICONS[id];
  return <span className="category"><Icon size={15} aria-hidden />{CATEGORIES[id]}</span>;
}
export const Categories = ({ mask }: { mask: number }) => (
  <span className="categories">{categoryList(mask).map((id) => <Category key={id} id={id} />)}</span>
);

type Tone = "good" | "wait" | "bad" | "quiet" | "blue";
export const Badge = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={`badge ${tone}`}>{children}</span>;

export function CampaignBadge({ campaign: c }: { campaign: Campaign }) {
  if (c.status === CampaignStatus.Active && c.deadline * 1000 < Date.now()) return <Badge tone="blue">Donations closed</Badge>;
  const map: Record<CampaignStatus, [Tone, string]> = {
    [CampaignStatus.Pending]: ["wait", "Awaiting approval"],
    [CampaignStatus.Active]: ["good", "Open for donations"],
    [CampaignStatus.Rejected]: ["bad", "Rejected"],
    [CampaignStatus.Completed]: ["quiet", "Completed"],
    [CampaignStatus.Cancelled]: ["bad", "Cancelled"],
  };
  const [tone, text] = map[c.status];
  return <Badge tone={tone}>{text}</Badge>;
}

export function OrgBadge({ status }: { status: OrgStatus }) {
  const map: Record<OrgStatus, [Tone, string]> = {
    [OrgStatus.None]: ["quiet", "Not registered"],
    [OrgStatus.Pending]: ["wait", "Awaiting review"],
    [OrgStatus.Approved]: ["good", "Verified"],
    [OrgStatus.Rejected]: ["bad", "Rejected"],
    [OrgStatus.Suspended]: ["bad", "Suspended"],
  };
  const [tone, text] = map[status];
  return <Badge tone={tone}>{text}</Badge>;
}

export function VoucherBadge({ voucher: v }: { voucher: Voucher }) {
  if (isExpired(v)) return <Badge tone="bad">Expired</Badge>;
  const map: Record<VoucherStatus, [Tone, string]> = {
    [VoucherStatus.Active]: ["good", v.redeemed > 0n ? "Partly used" : "Ready to use"],
    [VoucherStatus.Redeemed]: ["quiet", "Fully used"],
    [VoucherStatus.Expired]: ["quiet", "Expired, returned"],
    [VoucherStatus.Revoked]: ["quiet", "Withdrawn"],
  };
  const [tone, text] = map[v.status];
  return <Badge tone={tone}>{text}</Badge>;
}

export function Address({ value }: { value: string }) {
  const short = `${value.slice(0, 6)}…${value.slice(-4)}`;
  if (EXPLORER_URL) return <a className="hash" href={`${EXPLORER_URL}/address/${value}`} target="_blank" rel="noreferrer" title={value}>{short}</a>;
  return <span className="hash" title={value}>{short}</span>;
}
export function Tx({ hash }: { hash: string }) {
  const short = `${hash.slice(0, 8)}…${hash.slice(-4)}`;
  if (EXPLORER_URL) return <a className="hash" href={`${EXPLORER_URL}/tx/${hash}`} target="_blank" rel="noreferrer" title={hash}>{short}</a>;
  return <span className="hash" title={hash}>{short}</span>;
}
/** A known name with its address underneath. */
export function Party({ address }: { address: string }) {
  const { nameOf } = useApp();
  const name = nameOf(address);
  return <span className="party">{!name.includes("…") && <b>{name}</b>}<Address value={address} /></span>;
}

export const Stat = ({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) => (
  <div className="stat"><dt>{label}</dt><dd>{value}</dd>{note && <small>{note}</small>}</div>
);

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="empty"><b>{title}</b>{children && <p>{children}</p>}</div>
);

/** A voucher drawn as a ration coupon: stub, perforation, body. */
export function Coupon({ voucher: v, title, holder, children }: { voucher: Voucher; title: string; holder?: string; children?: ReactNode }) {
  const Icon = CATEGORY_ICONS[v.category];
  const dead = v.status !== VoucherStatus.Active || isExpired(v);
  return (
    <article className={`coupon${dead ? " spent" : ""}`}>
      <div className="stub">
        <Icon size={30} strokeWidth={1.75} aria-hidden />
        <span>{CATEGORIES[v.category]}</span>
        <em>No. {String(v.id).padStart(5, "0")}</em>
      </div>
      <div className="coupon-body">
        <div className="coupon-top">
          <div>
            <strong className="amount">{pkr(remaining(v))}</strong>
            <span className="muted"> left of {pkr(v.amount)}</span>
          </div>
          <VoucherBadge voucher={v} />
        </div>
        <p className="coupon-title">{title}</p>
        <p className="muted small">{holder && <>{holder} · </>}{isExpired(v) ? "Expired" : "Use by"} {date(v.expiresAt)}</p>
        {children}
      </div>
    </article>
  );
}

// -------------------------------------------------------------------- forms

export const Field = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) => (
  <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
);

export function CategoryPicker({ allowed = 31, legend, hint }: { allowed?: number; legend: string; hint?: string }) {
  return (
    <fieldset className="field picks">
      <legend>{legend}</legend>
      <div>{categoryList(allowed).map((id) => (
        <label key={id}><input type="checkbox" name="category" value={id} /><Category id={id} /></label>
      ))}</div>
      {hint && <small>{hint}</small>}
    </fieldset>
  );
}
export const pickedMask = (data: FormData) => data.getAll("category").reduce((m, id) => m | (1 << Number(id)), 0);

/** Form that disables itself while a transaction is pending and clears after success. */
export function Form({ submit, onSubmit, children, disabled }: {
  submit: string; onSubmit: (data: FormData) => Promise<boolean>; children: ReactNode; disabled?: boolean;
}) {
  const { busy } = useApp();
  const [working, setWorking] = useState(false);
  const handle = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setWorking(true);
    try { if (await onSubmit(new FormData(form))) form.reset(); } finally { setWorking(false); }
  };
  return (
    <form onSubmit={handle} className="form">
      {children}
      <button className="btn primary" disabled={busy || working || disabled}>{working ? "Working…" : submit}</button>
    </form>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()} aria-label={title}>
      <div className="modal">
        <header><h2>{title}</h2><button className="icon-btn" onClick={() => ref.current!.close()} aria-label="Close"><X size={20} /></button></header>
        {children}
      </div>
    </dialog>
  );
}

/** Tabs whose selection survives reloads through the URL hash. */
export function Tabs({ tabs }: { tabs: { id: string; label: string; count?: number; content: ReactNode }[] }) {
  const fromHash = () => tabs.find((t) => t.id === location.hash.slice(1))?.id;
  const [active, setActive] = useState(fromHash() ?? tabs[0].id);
  const current = tabs.find((t) => t.id === active) ?? tabs[0];
  return (
    <>
      <nav className="tabs" aria-label="Sections">
        {tabs.map((t) => (
          <button key={t.id} aria-current={t === current ? "page" : undefined}
            onClick={() => { setActive(t.id); history.replaceState(history.state, "", `#${t.id}`); }}>
            {t.label}{!!t.count && <span className="count">{t.count}</span>}
          </button>
        ))}
      </nav>
      <div className="tab-body" key={current.id}>{current.content}</div>
    </>
  );
}
