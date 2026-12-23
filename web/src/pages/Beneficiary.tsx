import { Copy } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { explainError } from "../chain/client";
import { CODE_LIFETIME, createPaymentCode } from "../chain/codes";
import {
  OrgKind, OrgStatus, hasCategory, isUsable, remaining, same, sum, type Voucher,
} from "../chain/model";
import { useApp } from "../state";
import { Coupon, Empty, Field, Form, Modal, Stat, dateTime, parsePkr, pkr } from "../ui";

function PaymentCode({ voucher: v, onClose }: { voucher: Voucher; onClose: () => void }) {
  const { data, account, notify, nameOf } = useApp();
  const [code, setCode] = useState<{ text: string; vendor: string; amount: bigint; startedWith: bigint; expires: number } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const shops = data!.organisations.filter((o) => o.kind === OrgKind.Vendor && o.status === OrgStatus.Approved && hasCategory(o.categories, v.category));
  // The page refreshes with each block, so the voucher balance shows when the shop has been paid.
  const paid = code && v.redeemed > code.startedWith;
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const left = code ? code.expires - now : 0;
  const expired = !!code && !paid && left <= 0;

  // Tick once a second while a code is on screen, so the household sees how long it stays valid.
  useEffect(() => {
    if (!code || paid) return;
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, [code, paid]);

  useEffect(() => {
    if (code && !paid && !expired) QRCode.toCanvas(canvas.current!, code.text, { width: 600, margin: 2, errorCorrectionLevel: "L", color: { dark: "#0f2236" } });
  }, [code, paid, expired]);

  if (code && paid) {
    return <Modal title="Payment complete" onClose={onClose}><p>{nameOf(code.vendor)} was paid {pkr(code.amount)}. You have {pkr(remaining(v))} left on this voucher.</p><button className="btn primary" onClick={onClose}>Done</button></Modal>;
  }
  if (code && expired) {
    return (
      <Modal title="Code expired" onClose={onClose}>
        <p>This payment code is no longer valid, so nobody can use it. Make a new one when you are at the shop.</p>
        <button className="btn primary" onClick={() => setCode(null)}>Make a new code</button>
      </Modal>
    );
  }
  if (code) {
    return (
      <Modal title="Show this to the shop" onClose={onClose}>
        <div className="qr">
          <strong className="amount">{pkr(code.amount)}</strong>
          <span>to {nameOf(code.vendor)}</span>
          <canvas ref={canvas} role="img" aria-label="Payment code to scan" />
          <button className="btn" onClick={() => navigator.clipboard.writeText(code.text).then(() => notify("good", "Payment code copied"), () => notify("bad", "Could not copy the code."))}><Copy size={18} />Copy code</button>
          <p className="small" role="timer" aria-live="off"><b>Valid for {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</b></p>
          <p className="muted small">Works once, only at this shop, until {dateTime(code.expires)}. Check that you have your goods before you show it.</p>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title="Pay a shop" onClose={onClose}>
      {shops.length ? (
        <Form submit="Create payment code" onSubmit={async (d) => {
          const amount = parsePkr(d.get("amount")), vendor = String(d.get("vendor"));
          if (amount <= 0n || amount > remaining(v)) { notify("bad", `Enter an amount up to ${pkr(remaining(v))}.`); return false; }
          try {
            const text = await createPaymentCode(account!.signer, v.id, vendor, amount);
            setCode({ text, vendor, amount, startedWith: v.redeemed, expires: Math.floor(Date.now() / 1000) + CODE_LIFETIME });
          } catch (e) { notify("bad", explainError(e)); }
          return false;
        }}>
          <Field label="Shop"><select name="vendor">{shops.map((s) => <option key={s.account} value={s.account}>{s.name}, {s.location}</option>)}</select></Field>
          <Field label="Amount (PKR)" hint={`You have ${pkr(remaining(v))} on this voucher.`}><input name="amount" inputMode="decimal" required autoFocus /></Field>
        </Form>
      ) : <Empty title="No shop available yet">No verified shop supplies this type of aid at the moment. Ask the NGO that gave you the voucher.</Empty>}
    </Modal>
  );
}

export function Beneficiary() {
  const { data, account, person } = useApp();
  const [paying, setPaying] = useState<number | null>(null);
  const mine = data!.vouchers.filter((v) => same(v.beneficiary, account!.address)).reverse();
  const usable = mine.filter(isUsable);
  const past = mine.filter((v) => !isUsable(v));
  const title = (v: Voucher) => data!.campaigns[v.campaignId].title;
  return (
    <div className="stack">
      {!person!.active && <div className="banner bad">Your registration is suspended, so vouchers cannot be used. Contact the NGO that registered you.</div>}
      <dl className="stats panel">
        <Stat label="Available to spend" value={pkr(sum(usable.map(remaining)))} />
        <Stat label="Used so far" value={pkr(sum(mine.map((v) => v.redeemed)))} />
      </dl>
      {usable.length ? (
        <div className="coupons">{usable.map((v) => (
          <Coupon key={v.id} voucher={v} title={title(v)}>
            <button className="btn primary" disabled={!person!.active || data!.paused} onClick={() => setPaying(v.id)}>Pay a shop</button>
          </Coupon>
        ))}</div>
      ) : <Empty title="No vouchers to use right now">New vouchers appear here as soon as an NGO issues them.</Empty>}
      {!!past.length && <><h2 style={{ marginTop: 16 }}>Past vouchers</h2><div className="coupons">{past.map((v) => <Coupon key={v.id} voucher={v} title={title(v)} />)}</div></>}
      {paying !== null && <PaymentCode voucher={data!.vouchers[paying]} onClose={() => setPaying(null)} />}
    </div>
  );
}
