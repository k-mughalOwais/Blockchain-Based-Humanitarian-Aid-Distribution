import { ScanLine } from "lucide-react";
import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";
import { parsePaymentCode, type PaymentCode } from "../chain/codes";
import { CATEGORIES, hasCategory, nowSeconds, remaining, same, sum } from "../chain/model";
import { useApp } from "../state";
import { Categories, Field, Modal, Party, Stat, pkr } from "../ui";
import { EventTable } from "./Ledger";

/** Reads a QR code from the camera. */
function Scanner({ onCode, onClose }: { onCode: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const done = useRef(onCode);
  done.current = onCode;
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    const look = () => {
      if (stopped) return;
      const v = video.current;
      if (v && v.readyState >= 2 && v.videoWidth) {
        canvas.width = v.videoWidth;
        canvas.height = v.videoHeight;
        context.drawImage(v, 0, 0);
        const found = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (found?.data) { done.current(found.data); return; }
      }
      timer = setTimeout(look, 200);
    };
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        video.current!.srcObject = stream;
        await video.current!.play();
        look();
      } catch { if (!stopped) setProblem("The camera is not available. Allow camera access, or paste the code instead."); }
    })();
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <Modal title="Scan payment code" onClose={onClose}>
      {problem ? <p>{problem}</p> : <><video ref={video} muted playsInline /><p className="muted">Hold the customer's code in front of the camera.</p></>}
    </Modal>
  );
}

export function Vendor() {
  const { data, account, org, act, busy, balance } = useApp();
  const [text, setText] = useState("");
  const [code, setCode] = useState<PaymentCode | null>(null);
  const [unreadable, setUnreadable] = useState("");
  const [scanning, setScanning] = useState(false);
  const sales = data!.events.filter((e) => e.name === "VoucherRedeemed" && same(e.args.vendor, account!.address));

  // Shown under the box rather than as a pop-up, so typing a code by hand does not raise an error per key.
  const check = (value: string) => {
    setText(value);
    setCode(null);
    setUnreadable("");
    if (!value.trim()) return;
    try { setCode(parsePaymentCode(value)); } catch (e) { setUnreadable((e as Error).message); }
  };

  const voucher = code && data!.vouchers[code.voucherId];
  // Tell the shopkeeper what is wrong before they hand over goods. The contract checks it all again.
  let problem = unreadable;
  if (code) {
    if (!voucher) problem = "This voucher does not exist.";
    else if (!same(code.vendor, account!.address)) problem = "This code was made for a different shop.";
    else if (code.deadline < nowSeconds()) problem = "This code has expired. Ask the customer for a new one.";
    else if (!hasCategory(org!.categories, voucher.category)) problem = `You are not approved to supply ${CATEGORIES[voucher.category].toLowerCase()}.`;
    else if (code.amount > remaining(voucher)) problem = "The voucher does not have enough left.";
  }
  return (
    <div className="stack">
      <div className="split">
        <section className="panel">
          <h2>Take a payment</h2>
          <div className="form">
            <div className="actions">
              <button className="btn primary" onClick={() => setScanning(true)}><ScanLine size={19} />Scan code</button>
              {text && <button className="btn" onClick={() => check("")}>Clear</button>}
            </div>
            <Field label="Or paste the customer's code"><textarea value={text} onChange={(e) => check(e.target.value)} spellCheck={false} placeholder="RC1…" /></Field>
            {code && voucher && (
              <div className="key-box" style={{ background: "var(--blue-wash)" }}>
                <strong className="amount">{pkr(code.amount)}</strong>
                <span>for {CATEGORIES[voucher.category].toLowerCase()}, from voucher {String(voucher.id).padStart(5, "0")}</span>
                <Party address={voucher.beneficiary} />
              </div>
            )}
            {problem && <p role="alert" style={{ color: "var(--bad)", fontWeight: 600 }}>{problem}</p>}
            {code && !problem && (
              <button className="btn primary" disabled={busy} onClick={async () => {
                if (await act(`Receiving ${pkr(code.amount)}`, (c) => c.relief.redeemVoucher(code.voucherId, code.amount, code.nonce, code.deadline, code.signature))) check("");
              }}>Accept {pkr(code.amount)}</button>
            )}
          </div>
        </section>
        <aside className="panel stack">
          <dl className="stats" style={{ gridTemplateColumns: "1fr" }}>
            <Stat label="Earned from vouchers" value={pkr(sum(sales.map((e) => e.args.amount)))} note={`${sales.length} payments`} />
            <Stat label="Wallet balance" value={pkr(balance)} />
          </dl>
          <div className="small"><span className="muted">You can accept vouchers for</span><br /><Categories mask={org!.categories} /></div>
        </aside>
      </div>
      <section className="panel"><h2>Payments received</h2><EventTable events={sales} empty={<p className="muted">No payments yet. Your first sale will appear here.</p>} /></section>
      {scanning && <Scanner onClose={() => setScanning(false)} onCode={(value) => { setScanning(false); check(value); }} />}
    </div>
  );
}
